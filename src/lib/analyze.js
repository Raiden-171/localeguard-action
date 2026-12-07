"use strict";
// Compare one locale file against its base. Pure; read-only.
const { extract } = require("./placeholders");

const ICU_FORMATS = new Set(["json", "arb", "yaml"]);
const RTL_LANGS = new Set(["ar", "fa", "ur"]);

function issue(code, severity, key, line, params, message) {
  return { code, severity, key, line: line || 1, params, message };
}
function hasLetters(s) { return /[A-Za-zÀ-ɏЀ-ӿ؀-ۿ぀-ヿ一-鿿가-힯ऀ-ॿ]/.test(s.replace(/\{[^}]*\}|%\S/g, "")); }
function edgeWs(s) { return [/^\s*/.exec(s)[0], /\s*$/.exec(s)[0]]; }

// Checks that need only one file (broken ICU syntax).
function checkFile(parsed, format) {
  const out = [];
  if (!ICU_FORMATS.has(format)) return out;
  for (const [key, e] of parsed.entries) {
    const x = extract(e.value, { icu: true });
    if (x.errors.length) out.push(issue("icu-syntax", "error", key, e.line, [key, x.errors[0]], "Invalid ICU syntax in \"" + key + "\": " + x.errors[0]));
  }
  return out;
}

function rtlHints(key, e, lang) {
  const out = [];
  const v = e.value;
  if (!/[؀-ۿ]/.test(v)) return out;
  // Only text segments that contain Arabic script count, so ICU syntax such as
  // "{count, plural, one {...}}" and placeholders like "{name}" are ignored.
  const asciiPunct = v.split(/[{}]/).some((seg) => /[؀-ۿ]/.test(seg) && (/[?]/.test(seg) || /(^|[^\d]),(?!\d)/.test(seg) || /;/.test(seg)));
  if (asciiPunct) {
    out.push(issue("rtl-hint", "info", key, e.line, [key, "ASCII ? , ; used inside right-to-left text; consider the Arabic-script forms"], "RTL hint for \"" + key + "\": ASCII ? , ; used inside right-to-left text; consider the Arabic-script forms"));
  } else if (/^[.!:()]/.test(v) || /[؀-ۿ][A-Za-z0-9]/.test(v) && /[A-Za-z0-9]\s*[.!:]$/.test(v)) {
    out.push(issue("rtl-hint", "info", key, e.line, [key, "punctuation at a text edge may render on the wrong side; check the bidi display"], "RTL hint for \"" + key + "\": punctuation at a text edge may render on the wrong side; check the bidi display"));
  }
  return out;
}

// base, other: parser results. opts: {format, locale}
function compare(base, other, opts) {
  const format = opts.format;
  const lang = String(opts.locale || "").split(/[-_]/)[0].toLowerCase();
  const out = [];
  for (const [key, b] of base.entries) {
    if (!other.entries.has(key)) {
      out.push(issue("missing-key", "error", key, 1, [key], "Missing key \"" + key + "\" (present in base locale)."));
    }
  }
  for (const [key, e] of other.entries) {
    const b = base.entries.get(key);
    if (!b) { out.push(issue("extra-key", "warning", key, e.line, [key], "Extra key \"" + key + "\" (not in base locale).")); continue; }
    const bv = b.value !== "" ? b.value : (b.source || "");
    const v = e.value;
    if (v.trim() === "") {
      if (bv.trim() !== "") out.push(issue("empty-value", "warning", key, e.line, [key], "Empty value for \"" + key + "\"."));
      continue;
    }
    const icu = ICU_FORMATS.has(format);
    const bt = extract(bv, { icu }).tokens;
    const vt = extract(v, { icu }).tokens;
    if (bt.join("\u0001") !== vt.join("\u0001")) {
      const f = (a) => (a.length ? a.join(" ") : "none");
      out.push(issue("placeholder-mismatch", "error", key, e.line, [key, f(bt), f(vt)], "Placeholder mismatch for \"" + key + "\": expected " + f(bt) + ", found " + f(vt) + "."));
    }
    if (v === bv && bv.length >= 4 && hasLetters(bv) && !(e.fuzzy)) {
      out.push(issue("untranslated", "info", key, e.line, [key], "\"" + key + "\" is identical to the base text (untranslated?)."));
    }
    const [bl, bt2] = edgeWs(bv), [vl, vt2] = edgeWs(v);
    if (bl !== vl || bt2 !== vt2) out.push(issue("whitespace-diff", "warning", key, e.line, [key], "Leading or trailing whitespace differs from base for \"" + key + "\"."));
    if (RTL_LANGS.has(lang)) out.push(...rtlHints(key, e, lang));
  }
  out.push(...checkFile(other, format));
  return out;
}

module.exports = { compare, checkFile };
