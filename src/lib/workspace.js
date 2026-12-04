"use strict";
// Groups locale files, applies tier limits and runs the comparison. Pure; the caller supplies file text.
const { localeOf, sameLocale } = require("./locale");
const { parse } = require("./parsers");
const { compare, checkFile } = require("./analyze");

const FREE_FORMATS = new Set(["json", "arb"]);
const FREE_MAX_LOCALES = 3;

// files: [{path, text}]. opts: {baseLocale, pro}
function analyzeWorkspace(files, opts) {
  const baseLocale = (opts && opts.baseLocale) || "en";
  const pro = !!(opts && opts.pro);
  const result = { groups: [], skipped: [], notes: [], totals: { error: 0, warning: 0, info: 0, files: 0 } };
  const buckets = new Map();
  for (const f of files) {
    const info = localeOf(f.path);
    if (!info) continue;
    if (!pro && !FREE_FORMATS.has(info.format)) { result.skipped.push({ path: f.path, reason: "format-pro" }); continue; }
    const locale = info.implicitBase ? baseLocale : info.locale;
    const k = info.groupKey;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push({ path: f.path, text: f.text, locale, format: info.format });
  }
  const seenLocales = new Set();
  const keys = Array.from(buckets.keys()).sort();
  for (const gk of keys) {
    const members = buckets.get(gk);
    const base = members.find((m) => sameLocale(m.locale, baseLocale));
    if (!base) { result.notes.push("No base-locale (" + baseLocale + ") file for group " + gk + "; skipped."); continue; }
    const group = { groupKey: gk, format: base.format, base: base.path, files: [] };
    const baseParsed = parse(base.format, base.text);
    seenLocales.add(baseLocale.toLowerCase());
    const baseIssues = baseParsed.errors.map((e) => ({ code: "parse-error", severity: "error", key: "", line: e.line, params: [e.message], message: "Could not parse file: " + e.message }))
      .concat(checkFile(baseParsed, base.format));
    group.files.push({ path: base.path, locale: base.locale, isBase: true, issues: baseIssues, keyCount: baseParsed.entries.size, missing: [] });
    const others = members.filter((m) => m !== base).sort((a, b) => a.locale.localeCompare(b.locale));
    for (const o of others) {
      const lk = o.locale.toLowerCase();
      if (!pro && !seenLocales.has(lk) && seenLocales.size >= FREE_MAX_LOCALES) { result.skipped.push({ path: o.path, reason: "locale-limit" }); continue; }
      seenLocales.add(lk);
      const p = parse(o.format, o.text);
      let issues = p.errors.map((e) => ({ code: "parse-error", severity: "error", key: "", line: e.line, params: [e.message], message: "Could not parse file: " + e.message }));
      if (!p.errors.length) issues = compare(baseParsed, p, { format: o.format, locale: o.locale });
      const missing = [];
      for (const [k, v] of baseParsed.entries) if (!p.entries.has(k)) missing.push({ key: k, value: v.value !== "" ? v.value : (v.source || "") });
      group.files.push({ path: o.path, locale: o.locale, isBase: false, issues, keyCount: p.entries.size, missing, format: o.format });
    }
    group.files[0].format = base.format;
    result.groups.push(group);
  }
  for (const g of result.groups) for (const f of g.files) {
    result.totals.files++;
    for (const i of f.issues) result.totals[i.severity]++;
  }
  return result;
}

module.exports = { analyzeWorkspace, FREE_FORMATS, FREE_MAX_LOCALES };
