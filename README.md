# Armory Codex

A personal desktop knowledge base for tanks and military aircraft. Each vehicle is a card with
structured data and free notes; cards link to the guns, engines and conflicts they share.

Status: Phase 6 of six in progress — Round A (comparison, units, light and dark theme), Round B (custom
types, fields, choice lists) and Round C (import from Wikipedia and Wikidata) are done; backup and the Trash follow. To try it with data, open **Settings → Load sample
data**; **Delete sample data** removes them again. If search results ever look out of date, **Settings →
Rebuild search index**. See [CHANGELOG.md](CHANGELOG.md) and the
[design](docs/superpowers/specs/2026-12-02-armory-codex-design.md).

## Install

Download `Armory Codex_0.6.0_x64-setup.exe` (or build it with `npm run app:bundle`; it lands in
`src-tauri\target\release\bundle\nsis\`) and run it. It installs for your Windows account only, with
no administrator prompt, and adds a Start menu shortcut.

The installer isn't signed, so on first run Windows SmartScreen says “Windows protected your PC”:
click **More info → Run anyway**.

Running a newer installer upgrades in place and keeps your library and settings. Uninstalling
(Settings → Apps) never deletes your library; remove its folder in Explorer if you want it gone.

## Prerequisites for building (Windows)

- Node.js 24 or newer (uses the built-in `node:sqlite` for tests)
- Rust (stable, MSVC toolchain) and Visual Studio Build Tools with C++
- Microsoft Edge WebView2 (included with Windows 11)

## Run

```powershell
npm install
npm run tauri dev
```

## Test

```powershell
npm test                 # unit and component tests (Vitest)
cargo test --manifest-path src-tauri/Cargo.toml
npm run test:e2e         # builds the debug app, then drives it with Playwright
```

Set `E2E_SKIP_BUILD=1` to reuse an existing debug build for end-to-end tests.

## Where your data lives

The library folder holds `armory.db`, a `media/` folder and `snapshots/` (a daily copy of the
database, the last 7 kept, plus a copy before any upgrade). By default it is
`%APPDATA%\com.armorycodex.desktop\library`; **Settings → Library & backup → Move…** puts it
elsewhere (keep it out of OneDrive or Dropbox — send automatic backups there instead). Backups are
`.zip` files holding the database and every picture; **Restore from a backup…** unpacks one beside
the library and switches to it. Deleted things wait in the **Trash** until you empty it.

In debug builds, the environment variable `ARMORY_LIBRARY_DIR` picks the library folder (the tests do
this).

## Code layout

- `src/core` — domain, field system, units, calculators, migrations and repositories. Plain
  TypeScript with no Tauri, React or DOM imports, so it can run on a phone or a server later.
- `src/platform` — adapters: the Tauri bridge for the app, Node for tests and scripts.
- `src/ui` — the React interface; it reaches data only through repositories.
- `src-tauri` — the thin Rust SQLite bridge and window handling.
