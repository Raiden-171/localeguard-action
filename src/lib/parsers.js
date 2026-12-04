"use strict";
// Read-only parsers. Each returns { entries: Map<key,{value,line,source?}>, errors: [{message,line}] }.
// line is 1-based. No file system or vscode access.

function lineAt(text, index) {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}
function blank(s) { return s.replace(/[^\n]/g, " "); }
function newResult() { return { entries: new Map(), errors: [] }; }

// ---------- JSON / ARB ----------
function lineForPath(text, segs) {
  let pos = 0, found = false;
  for (const seg of segs) {
    const idx = text.indexOf(JSON.stringify(seg), pos);
    if (idx < 0) break;
    pos = idx; found = true;
  }
  return found ? lineAt(text, pos) : 1;
}

function flatten(obj, segs, out, text, isArb) {
  for (const k of Object.keys(obj)) {
    if (isArb && segs.length === 0 && k.charAt(0) === "@") continue;
    const v = obj[k];
    const s2 = segs.concat([k]);
    if (v !== null && typeof v === "object") {
      if (Array.isArray(v)) v.forEach((x, i) => {
        const sa = s2.concat([String(i)]);
        if (x !== null && typeof x === "object") flatten(x, sa, out, text, false);
        else out.set(sa.join("."), { value: x === null ? "" : String(x), line: lineForPath(text, s2) });
      });
      else flatten(v, s2, out, text, false);
    } else {
      out.set(s2.join("."), { value: v === null ? "" : String(v), line: lineForPath(text, s2) });
    }
  }
}

function parseJson(text, isArb) {
  const r = newResult();
  let obj;
  try { obj = JSON.parse(text.replace(/^﻿/, "")); }
  catch (e) { r.errors.push({ message: String(e.message), line: 1 }); return r; }
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    r.errors.push({ message: "Top level must be an object", line: 1 }); return r;
  }
  flatten(obj, [], r.entries, text, isArb);
  return r;
}

// ---------- PO ----------
function poUnescape(s) {
  return s.replace(/\\(n|t|r|"|\\)/g, (m, c) => ({ n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\" }[c]));
}
function parsePo(text) {
  const r = newResult();
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  let cur = null, field = null;
  const flush = () => {
    if (!cur) return;
    if (cur.msgid !== undefined && !(cur.msgid === "" && cur.ctxt === undefined)) {
      const forms = Object.keys(cur.str).sort().map((k) => cur.str[k]);
      const key = cur.ctxt !== undefined ? cur.ctxt + "|" + cur.msgid : cur.msgid;
      if (!cur.fuzzy) r.entries.set(key, { value: forms.join("\n"), source: cur.msgid, line: cur.line });
      else r.entries.set(key, { value: forms.join("\n"), source: cur.msgid, line: cur.line, fuzzy: true });
    }
    cur = null; field = null;
  };
  lines.forEach((raw, i) => {
    const ln = raw.trim();
    if (ln === "") { flush(); return; }
    if (ln.startsWith("#")) {
      if (cur && cur.msgid !== undefined) flush();
      if (ln.startsWith("#,") && /\bfuzzy\b/.test(ln)) { cur = cur || { str: {}, line: i + 1 }; cur.fuzzy = true; }
      return;
    }
    let m;
    if ((m = /^msgctxt\s+"(.*)"$/.exec(ln))) {
      if (cur && cur.msgid !== undefined) flush();
      cur = cur || { str: {}, line: i + 1 }; cur.ctxt = poUnescape(m[1]); field = "ctxt";
    } else if ((m = /^msgid\s+"(.*)"$/.exec(ln))) {
      if (cur && cur.msgid !== undefined) flush();
      cur = cur || { str: {}, line: i + 1 }; cur.msgid = poUnescape(m[1]); cur.line = i + 1; field = "msgid";
    } else if ((m = /^msgid_plural\s+"(.*)"$/.exec(ln))) {
      if (!cur) { r.errors.push({ message: "msgid_plural without msgid", line: i + 1 }); return; }
      field = "plural";
    } else if ((m = /^msgstr(?:\[(\d+)\])?\s+"(.*)"$/.exec(ln))) {
      if (!cur) { r.errors.push({ message: "msgstr without msgid", line: i + 1 }); return; }
      field = "str" + (m[1] || "0"); cur.str[field] = poUnescape(m[2]);
    } else if ((m = /^"(.*)"$/.exec(ln))) {
      if (!cur || !field) { r.errors.push({ message: "Stray string continuation", line: i + 1 }); return; }
      const v = poUnescape(m[1]);
      if (field === "ctxt") cur.ctxt += v; else if (field === "msgid") cur.msgid += v;
      else if (field === "plural") { /* ignored */ } else cur.str[field] += v;
    } else {
      r.errors.push({ message: "Unrecognised line: " + ln.slice(0, 40), line: i + 1 });
    }
  });
  flush();
  return r;
}

// ---------- Android strings.xml ----------
function xmlUnescape(s) {
  s = s.replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, "$1");
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&")
    .replace(/\\(['"@?])/g, "$1").replace(/\\n/g, "\n");
}
function parseAndroid(text) {
  const r = newResult();
  const src = text.replace(/<!--[\s\S]*?-->/g, blank);
  if (!/<resources[\s>]/.test(src)) r.errors.push({ message: "No <resources> element", line: 1 });
  const re = /<string\b([^>]*?)(?:\/>|>([\s\S]*?)<\/string>)/g;
  let m;
  while ((m = re.exec(src))) {
    const name = /\bname\s*=\s*"([^"]*)"/.exec(m[1]);
    if (!name) { r.errors.push({ message: "<string> without name", line: lineAt(src, m.index) }); continue; }
    if (/\btranslatable\s*=\s*"false"/.test(m[1])) continue;
    r.entries.set(name[1], { value: xmlUnescape(m[2] || ""), line: lineAt(src, m.index) });
  }
  const pr = /<plurals\b([^>]*)>([\s\S]*?)<\/plurals>/g;
  while ((m = pr.exec(src))) {
    const name = /\bname\s*=\s*"([^"]*)"/.exec(m[1]);
    if (!name) continue;
    const ir = /<item\b([^>]*?)>([\s\S]*?)<\/item>/g;
    let im;
    while ((im = ir.exec(m[2]))) {
      const q = /\bquantity\s*=\s*"([^"]*)"/.exec(im[1]);
      r.entries.set(name[1] + "#" + (q ? q[1] : "?"), { value: xmlUnescape(im[2]), line: lineAt(src, m.index) });
    }
  }
  if (!src.includes("</resources>") && /<resources[\s>]/.test(src)) r.errors.push({ message: "Missing </resources>", line: lineAt(src, src.length) });
  return r;
}

// ---------- iOS .strings ----------
function strUnescape(s) {
  return s.replace(/\\(n|t|r|"|\\)/g, (m, c) => ({ n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\" }[c]));
}
function parseStrings(text) {
  const r = newResult();
  const re = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g;
  const src = text.replace(/^﻿/, "");
  let m, residue = "", last = 0;
  while ((m = re.exec(src))) {
    residue += src.slice(last, m.index); last = re.lastIndex;
    if (m[1] !== undefined) r.entries.set(strUnescape(m[1]), { value: strUnescape(m[2]), line: lineAt(src, m.index) });
  }
  residue += src.slice(last);
  if (residue.trim() !== "") {
    const at = src.indexOf(residue.trim().slice(0, 10));
    r.errors.push({ message: "Unparsed content: " + residue.trim().slice(0, 40), line: at >= 0 ? lineAt(src, at) : 1 });
  }
  return r;
}

// ---------- YAML (Rails style maps, scalars, simple lists) ----------
function yamlScalar(rest, lines, idx) {
  // returns {value, consumed} where consumed counts extra lines taken
  rest = rest.trim();
  let consumed = 0;
  if (rest[0] === '"' || rest[0] === "'") {
    const q = rest[0];
    let buf = rest;
    const closed = (t) => {
      let i = 1;
      while (i < t.length) {
        if (q === '"' && t[i] === "\\") { i += 2; continue; }
        if (q === "'" && t[i] === "'" && t[i + 1] === "'") { i += 2; continue; }
        if (t[i] === q) return i;
        i++;
      }
      return -1;
    };
    let end = closed(buf);
    while (end < 0 && idx + consumed + 1 < lines.length) { consumed++; buf += " " + lines[idx + consumed].trim(); end = closed(buf); }
    if (end < 0) return { value: buf.slice(1), consumed, error: "Unterminated quoted string" };
    const body = buf.slice(1, end);
    const value = q === '"'
      ? body.replace(/\\(n|t|"|\\|\/)/g, (m, c) => ({ n: "\n", t: "\t", '"': '"', "\\": "\\", "/": "/" }[c]))
      : body.replace(/''/g, "'");
    return { value, consumed };
  }
  return { value: rest.replace(/\s+#.*$/, "").trim(), consumed };
}

function parseYaml(text) {
  const r = newResult();
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const stack = []; // {indent, key}
  const counters = new Map();
  const entries = [];
  const keyRe = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:#\s][^:#]*?)\s*:(?:\s+(.*)|\s*)$/;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*(#.*)?$/.test(raw) || /^---\s*$/.test(raw)) continue;
    if (/^\t/.test(raw) || /^ *\t/.test(raw)) { r.errors.push({ message: "Tab used for indentation", line: i + 1 }); continue; }
    const indent = raw.length - raw.trimStart().length;
    const body = raw.trim();
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack.map((s) => s.key);
    let m;
    if (body.startsWith("- ") || body === "-") {
      const pk = parent.join(".");
      const n = counters.get(pk) || 0; counters.set(pk, n + 1);
      const rest = body.slice(1).trim();
      if (rest) { const sc = yamlScalar(rest, lines, i); i += sc.consumed; entries.push([parent.concat([String(n)]), sc.value, i + 1]); }
      continue;
    }
    if (!(m = keyRe.exec(body))) { r.errors.push({ message: "Cannot parse line: " + body.slice(0, 40), line: i + 1 }); continue; }
    let key = m[1];
    if (key[0] === '"' || key[0] === "'") key = key.slice(1, -1);
    const rest = (m[2] || "").trim();
    if (rest === "" || rest[0] === "#" || rest[0] === "&") {
      stack.push({ indent, key }); counters.set(parent.concat([key]).join("."), 0); continue;
    }
    if (/^[|>][+-]?\d*$/.test(rest)) {
      const folded = rest[0] === ">";
      const parts = [];
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].length - lines[j].trimStart().length > indent)) { parts.push(lines[j].trim()); j++; }
      while (parts.length && parts[parts.length - 1] === "") parts.pop();
      entries.push([parent.concat([key]), parts.join(folded ? " " : "\n"), i + 1]);
      i = j - 1; continue;
    }
    const sc = yamlScalar(rest, lines, i);
    if (sc.error) r.errors.push({ message: sc.error, line: i + 1 });
    entries.push([parent.concat([key]), sc.value, i + 1]);
    i += sc.consumed;
  }
  // Strip a single locale root such as "en:" (Rails).
  let strip = 0;
  if (entries.length && entries.every((e) => e[0].length > 1 && e[0][0] === entries[0][0][0]) && /^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,4})?$/.test(entries[0][0][0])) strip = 1;
  for (const [path, value, line] of entries) r.entries.set(path.slice(strip).join("."), { value, line });
  return r;
}

const FORMATS = { json: (t) => parseJson(t, false), arb: (t) => parseJson(t, true), po: parsePo, xml: parseAndroid, strings: parseStrings, yaml: parseYaml };
function parse(format, text) {
  const fn = FORMATS[format];
  if (!fn) throw new Error("Unsupported format: " + format);
  return fn(String(text));
}

module.exports = { parse, parseJson, parsePo, parseAndroid, parseStrings, parseYaml, lineAt };
