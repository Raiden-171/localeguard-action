"use strict";
// Plain Node test runner:  node test/run.js   (spawns the action entry with INPUT_* env vars)
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const root = path.join(__dirname, "..");
const entry = path.join(root, "dist", "index.js");

function runAction(inputs, extra) {
  const env = Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: "1", GITHUB_WORKSPACE: root });
  delete env.GITHUB_STEP_SUMMARY;
  for (const k of Object.keys(inputs)) env["INPUT_" + k.toUpperCase()] = inputs[k];
  Object.assign(env, extra || {});
  const r = spawnSync(process.execPath, [entry], { cwd: root, env, encoding: "utf8" });
  return { code: r.status, out: r.stdout || "", err: r.stderr || "" };
}

const tests = [];
const test = (n, f) => tests.push({ n, f });
const eq = (a, b, m) => { if (a !== b) throw new Error((m || "") + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const has = (s, sub) => { if (!s.includes(sub)) throw new Error("missing: " + sub + "\n" + s.slice(0, 600)); };

test("clean fixtures pass with exit 0", () => {
  const r = runAction({ path: "test/fixtures/clean" });
  eq(r.code, 0); has(r.out, "0 error(s), 0 warning(s)");
});
test("json fixture: annotations for missing/mismatch/extra", () => {
  const r = runAction({ path: "test/fixtures/json" });
  eq(r.code, 1);
  has(r.out, "::error file=test/fixtures/json/fr.json,line=1,title=LocaleGuard missing-key::Missing key \"cancel\"");
  has(r.out, "LocaleGuard placeholder-mismatch");
  has(r.out, "::warning file=test/fixtures/json/fr.json");
  has(r.out, "LocaleGuard extra-key");
  has(r.out, "::error::LocaleGuard failed (fail-on: error).");
});
test("fail-on never exits 0 despite errors", () => {
  const r = runAction({ path: "test/fixtures/json", "fail-on": "never" });
  eq(r.code, 0); has(r.out, "::error file=");
});
test("fail-on warning fails on warnings only", () => {
  // json-flat/de.json: check it has no errors but some warnings or errors; use temp dir for a deterministic warning-only case
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "lg-"));
  fs.writeFileSync(path.join(d, "en.json"), '{"a":"Hello"}');
  fs.writeFileSync(path.join(d, "fr.json"), '{"a":"Bonjour","b":"Extra"}');
  const w = runAction({ path: d, "fail-on": "warning" }, { GITHUB_WORKSPACE: d });
  eq(w.code, 1, "warning mode");
  const e = runAction({ path: d, "fail-on": "error" }, { GITHUB_WORKSPACE: d });
  eq(e.code, 0, "error mode");
  has(e.out, "::warning file=fr.json");
});
test("all formats supported (po, xml, strings, yaml, arb) with no locale limit", () => {
  const r = runAction({ path: "test/fixtures", "fail-on": "never" });
  eq(r.code, 0);
  for (const f of ["po/fr.po", "android/res/values-fr/strings.xml", "ios/fr.lproj/Localizable.strings", "yaml/fr.yml", "arb/app_ar.arb"]) {
    has(r.out, "file=test/fixtures/" + f);
  }
});
test("formats input restricts the scan", () => {
  const r = runAction({ path: "test/fixtures", formats: "po", "fail-on": "never" });
  has(r.out, "po/fr.po"); if (r.out.includes("json/fr.json")) throw new Error("json should be excluded");
});
test("invalid fail-on and missing path exit 1", () => {
  eq(runAction({ path: "test/fixtures/json", "fail-on": "bogus" }).code, 1);
  eq(runAction({ path: "does/not/exist" }).code, 1);
});
test("job summary written with editor line", () => {
  const f = path.join(os.tmpdir(), "lg-summary-" + process.pid + ".md");
  try { fs.unlinkSync(f); } catch (e) {}
  runAction({ path: "test/fixtures/json" }, { GITHUB_STEP_SUMMARY: f });
  const s = fs.readFileSync(f, "utf8");
  has(s, "## LocaleGuard i18n Check"); has(s, "| Severity | File | Line | Code | Detail |");
  has(s, "Get inline diagnostics and quick-fixes in your editor: [LocaleGuard for VS Code](https://open-vsx.org/extension/raiden-171/localeguard)");
  fs.unlinkSync(f);
});
test("no network or process APIs in source", () => {
  const files = [path.join(root, "src", "index.js")].concat(fs.readdirSync(path.join(root, "src", "lib")).map((n) => path.join(root, "src", "lib", n)));
  for (const f of files) {
    const t = fs.readFileSync(f, "utf8");
    if (/require\(["'](https?|net|dns|tls|http2|child_process|dgram)["']\)|\bfetch\s*\(|XMLHttpRequest/.test(t)) throw new Error("network/process API in " + f);
  }
});

let pass = 0, fail = 0;
for (const t of tests) {
  try { t.f(); pass++; console.log("PASS " + t.n); } catch (e) { fail++; console.log("FAIL " + t.n + " :: " + e.message); }
}
console.log("RESULT pass=" + pass + " fail=" + fail + " total=" + tests.length);
process.exit(fail ? 1 : 0);
