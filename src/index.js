"use strict";
// LocaleGuard i18n Check - GitHub Action entry. Zero dependencies, no network access.
const fs = require("fs");
const path = require("path");
const { analyzeWorkspace } = require("./lib/workspace");
const { localeOf } = require("./lib/locale");

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".dart_tool", "Pods", "DerivedData", "vendor", ".gradle"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 5000;
const EDITOR_LINE = "Get inline diagnostics and quick-fixes in your editor: [LocaleGuard for VS Code](https://open-vsx.org/extension/raiden-171/localeguard)";

function input(env, name, def) {
  const v = env["INPUT_" + name.toUpperCase().replace(/ /g, "_")];
  return v !== undefined && String(v).trim() !== "" ? String(v).trim() : def;
}

function walk(root, out, state) {
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
  ents.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of ents) {
    if (state.count >= MAX_FILES) { state.truncated = true; return; }
    const full = path.join(root, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full, out, state); }
    else if (e.isFile() && localeOf(path.relative(state.base, full))) { out.push(full); state.count++; }
  }
}

function esc(s) { return String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A"); }
function escProp(s) { return esc(s).replace(/:/g, "%3A").replace(/,/g, "%2C"); }
function cell(s) { return String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " "); }

// env: process.env-like. Returns { exitCode, stdout, summary, result }
function run(env, cwd) {
  const out = [];
  const workspace = env.GITHUB_WORKSPACE || cwd;
  const scanPath = path.resolve(cwd, input(env, "path", "."));
  const baseLocale = input(env, "base-locale", "en");
  const failOn = input(env, "fail-on", "error").toLowerCase();
  if (!["error", "warning", "never"].includes(failOn)) {
    out.push("::error::Invalid fail-on value '" + esc(failOn) + "' (use error, warning or never).");
    return { exitCode: 1, stdout: out.join("\n") + "\n", summary: "" };
  }
  const formats = input(env, "formats", "all").toLowerCase();
  const allowed = formats === "all" ? null : new Set(formats.split(/[\s,]+/).filter(Boolean));
  if (!fs.existsSync(scanPath)) {
    out.push("::error::Path not found: " + esc(input(env, "path", ".")));
    return { exitCode: 1, stdout: out.join("\n") + "\n", summary: "" };
  }
  const state = { base: scanPath, count: 0, truncated: false };
  const found = [];
  walk(scanPath, found, state);
  const files = [];
  for (const f of found) {
    const rel = path.relative(scanPath, f).replace(/\\/g, "/");
    const info = localeOf(rel);
    if (allowed && !allowed.has(info.format)) continue;
    try {
      if (fs.statSync(f).size > MAX_FILE_BYTES) { out.push("::warning::Skipped " + escProp(rel) + " (over 5 MB)."); continue; }
      files.push({ path: rel, text: fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "") });
    } catch (e) { out.push("::warning::Could not read " + escProp(rel)); }
  }
  // pro:true removes the editor's free-tier limits; the Action supports every format and locale.
  const res = analyzeWorkspace(files, { baseLocale, pro: true });
  const prefix = path.relative(workspace, scanPath).replace(/\\/g, "/");
  const wsPath = (p) => (prefix && !prefix.startsWith("..") ? prefix + "/" + p : p);
  for (const g of res.groups) for (const f of g.files) for (const i of f.issues) {
    const cmd = i.severity === "error" ? "error" : i.severity === "warning" ? "warning" : "notice";
    out.push("::" + cmd + " file=" + escProp(wsPath(f.path)) + ",line=" + (i.line || 1) + ",title=" + escProp("LocaleGuard " + i.code) + "::" + esc(i.message));
  }
  for (const n of res.notes) out.push("::notice::" + esc(n));
  if (state.truncated) out.push("::warning::File scan stopped at " + MAX_FILES + " locale files.");
  out.push("LocaleGuard: " + res.totals.error + " error(s), " + res.totals.warning + " warning(s), " + res.totals.info + " info across " + res.totals.files + " file(s).");
  const t = res.totals;
  let exitCode = 0;
  if (failOn === "error" && t.error > 0) exitCode = 1;
  if (failOn === "warning" && (t.error > 0 || t.warning > 0)) exitCode = 1;
  if (exitCode) out.push("::error::LocaleGuard failed (fail-on: " + failOn + ").");

  const S = ["## LocaleGuard i18n Check", "",
    "Base locale: `" + baseLocale + "` | Errors: **" + t.error + "** | Warnings: **" + t.warning + "** | Info: " + t.info + " | Files: " + t.files, ""];
  for (const g of res.groups) {
    const rows = [];
    for (const f of g.files) for (const i of f.issues) rows.push("| " + i.severity + " | " + cell(wsPath(f.path)) + " | " + i.line + " | " + i.code + " | " + cell(i.message) + " |");
    S.push("### " + cell(g.groupKey), "");
    if (!rows.length) { S.push("No issues.", ""); continue; }
    S.push("| Severity | File | Line | Code | Detail |", "|---|---|---|---|---|", ...rows.slice(0, 200));
    if (rows.length > 200) S.push("", "_" + (rows.length - 200) + " more rows not shown._");
    S.push("");
  }
  if (!res.groups.length) S.push("No locale file groups with a base-locale file were found.", "");
  S.push("---", EDITOR_LINE, "");
  return { exitCode, stdout: out.join("\n") + "\n", summary: S.join("\n"), result: res };
}

function main() {
  const r = run(process.env, process.cwd());
  process.stdout.write(r.stdout);
  if (process.env.GITHUB_STEP_SUMMARY && r.summary) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, r.summary + "\n"); } catch (e) { process.stdout.write("::warning::Could not write job summary.\n"); }
  }
  process.exitCode = r.exitCode;
}

module.exports = { run, main };
if (require.main === module) main();
