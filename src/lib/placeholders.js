"use strict";
// Placeholder extraction and ICU syntax checking. Pure functions.

function matchBrace(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

const ARG_NAME = /^[A-Za-z0-9_.\-]+$/;

// Scans an ICU message. Adds "{name}" tokens to args and strings to errors.
function scanIcu(s, args, errors) {
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      if (s[i + 1] === "{" || s[i + 1] === "}") {
        const j = s.indexOf("'", i + 2);
        if (j === -1) { i = s.length; break; }
        i = j + 1; continue;
      }
      i++; continue;
    }
    if (c === "{") {
      const end = matchBrace(s, i);
      if (end < 0) { errors.push("unbalanced '{'"); return; }
      handleArg(s.slice(i + 1, end), args, errors);
      i = end + 1; continue;
    }
    if (c === "}") { errors.push("unmatched '}'"); i++; continue; }
    i++;
  }
}

function handleArg(inner, args, errors) {
  const c1 = inner.indexOf(",");
  const name = (c1 < 0 ? inner : inner.slice(0, c1)).trim();
  if (!name) { errors.push("empty argument"); return; }
  if (!ARG_NAME.test(name)) { errors.push("invalid argument name '" + name + "'"); return; }
  args.add("{" + name + "}");
  if (c1 < 0) return;
  const rest = inner.slice(c1 + 1);
  const c2 = rest.indexOf(",");
  const type = (c2 < 0 ? rest : rest.slice(0, c2)).trim();
  if (["number", "date", "time", "spellout", "ordinal", "duration"].includes(type)) return;
  if (!["plural", "select", "selectordinal"].includes(type)) { errors.push("unknown argument type '" + type + "'"); return; }
  if (c2 < 0) { errors.push("'" + type + "' has no branches"); return; }
  let opts = rest.slice(c2 + 1);
  let i = 0;
  const selectors = [];
  const off = /^\s*offset:\s*\d+/.exec(opts);
  if (off) i = off[0].length;
  while (i < opts.length) {
    while (i < opts.length && /\s/.test(opts[i])) i++;
    if (i >= opts.length) break;
    const b = opts.indexOf("{", i);
    if (b < 0) { errors.push("text outside branches: '" + opts.slice(i).trim() + "'"); break; }
    const sel = opts.slice(i, b).trim();
    if (!sel || /\s/.test(sel)) { errors.push("bad branch selector '" + sel + "'"); return; }
    const e = matchBrace(opts, b);
    if (e < 0) { errors.push("unbalanced branch for '" + sel + "'"); return; }
    selectors.push(sel);
    scanIcu(opts.slice(b + 1, e), args, errors);
    i = e + 1;
  }
  if (selectors.length && !selectors.includes("other")) errors.push("'" + type + "' on '" + name + "' is missing the 'other' branch");
  if (!selectors.length) errors.push("'" + type + "' on '" + name + "' has no branches");
}

// opts.icu: treat single braces as ICU arguments (json, arb, yaml). Otherwise match {name} simply.
function extract(str, opts) {
  opts = opts || {};
  let s = String(str);
  const tokens = [];
  const errors = [];
  s = s.replace(/\{\{\s*([\w.\-]+)\s*\}\}/g, (m, n) => { tokens.push("{{" + n + "}}"); return ""; });
  s = s.replace(/\$\{([^}]*)\}/g, (m, n) => { tokens.push("${" + n.trim() + "}"); return ""; });
  s = s.replace(/%\{([\w.]+)\}/g, (m, n) => { tokens.push("%{" + n + "}"); return ""; });
  s = s.replace(/%<(\w+)>[sdfiuxXeEgGcb]/g, (m, n) => { tokens.push("%<" + n + ">"); return ""; });
  s = s.replace(/%\((\w+)\)[sdfiu]/g, (m, n) => { tokens.push("%(" + n + ")"); return ""; });
  s = s.replace(/%%/g, "");
  s = s.replace(/%(?:(\d+)\$)?[-+#0]*\d*(?:\.\d+)?(?:ll|l|h)?([sdifuxXeEgGcboS@])/g, (m, pos, conv) => {
    const cv = conv === "i" ? "d" : conv;
    tokens.push(pos ? "%" + pos + "$" + cv : "%" + cv);
    return "";
  });
  if (opts.icu) {
    const args = new Set();
    if (s.indexOf("{") >= 0 || s.indexOf("}") >= 0) scanIcu(s, args, errors);
    for (const a of args) tokens.push(a);
  } else {
    s.replace(/\{([\w.\-]*)\}/g, (m, n) => { tokens.push("{" + n + "}"); return ""; });
  }
  // Named tokens are a set; positional printf tokens keep their multiplicity.
  const out = [];
  const seen = new Set();
  for (const t of tokens) {
    if (/^%[a-zA-Z@]$/.test(t)) out.push(t);
    else if (!seen.has(t)) { seen.add(t); out.push(t); }
  }
  out.sort();
  return { tokens: out, errors };
}

module.exports = { extract, scanIcu };
