"use strict";
// Markdown report builder (Pro). Pure.

function cell(s) { return String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " "); }

function buildReport(res, meta) {
  const m = meta || {};
  const L = [];
  L.push("# LocaleGuard report", "");
  L.push("Generated: " + (m.date || new Date().toISOString().slice(0, 10)) + " | Base locale: " + (m.baseLocale || "en"));
  L.push("", "Errors: " + res.totals.error + " | Warnings: " + res.totals.warning + " | Info: " + res.totals.info + " | Files: " + res.totals.files, "");
  for (const g of res.groups) {
    L.push("## " + g.groupKey, "");
    for (const f of g.files) {
      L.push("### " + f.path + " (" + f.locale + (f.isBase ? ", base" : "") + ", " + f.keyCount + " keys)", "");
      if (!f.issues.length) { L.push("No issues.", ""); continue; }
      L.push("| Severity | Code | Line | Key | Detail |", "|---|---|---|---|---|");
      for (const i of f.issues) L.push("| " + i.severity + " | " + i.code + " | " + i.line + " | " + cell(i.key) + " | " + cell(i.message) + " |");
      L.push("");
    }
  }
  if (res.skipped.length) {
    L.push("## Skipped (free tier)", "");
    for (const s of res.skipped) L.push("- " + s.path + " (" + s.reason + ")");
    L.push("");
  }
  for (const n of res.notes) L.push("- Note: " + n);
  return L.join("\n") + "\n";
}

module.exports = { buildReport };
