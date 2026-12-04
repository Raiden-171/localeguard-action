# LocaleGuard i18n Check

A free GitHub Action that checks your translation files in CI and fails the build on missing keys, placeholder mismatches and broken ICU syntax.

Supported formats: JSON (nested and flat), Flutter ARB, gettext PO, Android `strings.xml`, iOS/macOS `.strings`, YAML. Every format and any number of locales are checked, free.

## Usage

```yaml
name: i18n
on: [push, pull_request]
jobs:
  locales:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: raiden-171/localeguard-action@v1
        with:
          path: src/locales
          base-locale: en
          fail-on: error
```

## Inputs

| Input | Default | Description |
|---|---|---|
| `path` | `.` | Directory to scan, relative to the repository root. `node_modules`, `.git`, `dist` and `build` are skipped. |
| `base-locale` | `en` | Source-of-truth locale. Other locales are compared with it. |
| `fail-on` | `error` | `error`, `warning` or `never`. |
| `formats` | `all` | `all`, or a comma-separated list of `json,arb,po,xml,strings,yaml`. |

## What it checks

| Code | Severity | Meaning |
|---|---|---|
| `missing-key` | error | Key exists in the base locale but not in the translation. |
| `placeholder-mismatch` | error | `{name}`, `%s`, ICU arguments differ from the base text. |
| `icu-syntax` | error | Invalid ICU message syntax. |
| `parse-error` | error | The file could not be parsed. |
| `extra-key` | warning | Key not present in the base locale. |
| `empty-value` | warning | Translation is empty but base is not. |
| `whitespace-diff` | warning | Leading or trailing whitespace differs from base. |
| `untranslated` | info | Text identical to base. |
| `rtl-hint` | info | Punctuation hints for right-to-left languages. |

Findings appear as annotations on the files and as a Markdown table in the job summary.

## Example output

```
::error file=src/locales/fr.json,line=1,title=LocaleGuard missing-key::Missing key "cancel" (present in base locale).
::error file=src/locales/fr.json,line=3,title=LocaleGuard placeholder-mismatch::Placeholder mismatch for "app.greet": expected {name}, found {nom}.
LocaleGuard: 3 error(s), 3 warning(s), 1 info across 2 file(s).
```

## Privacy

The Action makes no network requests, sends no file contents anywhere and has no dependencies. It only reads locale files under `path` on the runner.

## Fix issues as you type

Get inline diagnostics and quick-fixes in your editor: [LocaleGuard for VS Code](https://marketplace.visualstudio.com/items?itemName=raiden-171.localeguard) (also on [Open VSX](https://open-vsx.org/extension/raiden-171/localeguard) for VSCodium, Cursor and Windsurf) (Pro: https://hamedgx.gumroad.com/l/hiodbi).

## Licence

This Action is open source under the MIT licence (see `LICENSE`). The LocaleGuard VS Code extension is a separate, proprietary product and is not covered by this licence.