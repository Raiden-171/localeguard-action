"use strict";
// Locale detection from file paths. Pure functions, no vscode or fs.

const LANGS = new Set(("af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu hi hr hu hy id is it ja " +
  "ka kk km kn ko lo lt lv mk ml mn mr ms my nb ne nl no pa pl pt ro ru si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh zu").split(" "));

function parseLocale(s) {
  const m = /^([A-Za-z]{2,3})((?:[-_][A-Za-z0-9]{2,4}){0,2})$/.exec(String(s));
  if (!m) return null;
  const lang = m[1].toLowerCase();
  if (!LANGS.has(lang)) return null;
  const rest = m[2].replace(/_/g, "-");
  return lang + rest;
}

function sameLocale(a, b) {
  return String(a).toLowerCase().replace(/_/g, "-") === String(b).toLowerCase().replace(/_/g, "-");
}

const FORMATS = { json: "json", arb: "arb", po: "po", xml: "xml", strings: "strings", yml: "yaml", yaml: "yaml" };

// Returns { locale|null, implicitBase, groupKey, format } or null when the path is not a locale file.
function localeOf(relPath) {
  const p = String(relPath).replace(/\\/g, "/");
  const parts = p.split("/");
  const file = parts[parts.length - 1];
  const em = /\.([A-Za-z]+)$/.exec(file);
  if (!em) return null;
  const ext = em[1].toLowerCase();
  const format = FORMATS[ext];
  if (!format) return null;
  const stem = file.slice(0, -(em[0].length));
  const withDir = (idx, repl) => { const c = parts.slice(); c[idx] = repl; return c.join("/"); };

  if (format === "xml") {
    if (file.toLowerCase() !== "strings.xml" || parts.length < 2) return null;
    const di = parts.length - 2;
    const m = /^values(?:-(.+))?$/.exec(parts[di]);
    if (!m) return null;
    const groupKey = withDir(di, "values-*");
    if (!m[1]) return { locale: null, implicitBase: true, groupKey, format };
    const loc = parseLocale(m[1].replace(/^b\+/, "").replace(/\+/g, "-").replace(/-r(?=[A-Za-z]{2}$)/, "-"));
    return loc ? { locale: loc, implicitBase: false, groupKey, format } : null;
  }
  if (format === "strings") {
    for (let i = parts.length - 2; i >= 0; i--) {
      const m = /^(.+)\.lproj$/.exec(parts[i]);
      if (!m) continue;
      const groupKey = withDir(i, "*.lproj");
      if (m[1] === "Base") return { locale: null, implicitBase: true, groupKey, format };
      const loc = parseLocale(m[1]);
      return loc ? { locale: loc, implicitBase: false, groupKey, format } : null;
    }
    return null;
  }
  if (parts.length >= 2) {
    const di = parts.length - 2;
    const dl = parseLocale(parts[di]);
    if (dl) return { locale: dl, implicitBase: false, groupKey: withDir(di, "*"), format };
  }
  const m = /^(?:(.*?)[._-])?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,4}){0,2})$/.exec(stem);
  if (!m) return null;
  const loc = parseLocale(m[2]);
  if (!loc) return null;
  const c = parts.slice();
  c[c.length - 1] = (m[1] ? stem.slice(0, stem.length - m[2].length) : "") + "*." + ext;
  return { locale: loc, implicitBase: false, groupKey: c.join("/"), format };
}

module.exports = { parseLocale, sameLocale, localeOf, LANGS };
