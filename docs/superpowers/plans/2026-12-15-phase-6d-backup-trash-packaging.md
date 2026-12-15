# Phase 6 Round D — Backup, Trash, library location, installer, Phase 5 leftovers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the library safe to keep and move: zip backups (manual and automatic) with restore, a Trash
for everything deleted, moving the library folder, a per-user Windows installer, and the 12 Phase 5 leftovers.

**Architecture:** Trash is pure core (`TrashRepo` over the existing `deleted_at` columns). Backups, restore
and moving are orchestrated in core (`src/core/library/`) through a `LibraryHost` port; the Tauri host is
Rust commands (zip, copy, checks, dialogs, app-data config, restart), and tests use an in-memory fake host.
Every file path the Rust side writes to was picked in a Rust-run Windows dialog this session ("granted"),
which also closes Phase 5 leftover 7.

**Tech Stack:** Tauri 2, Rust (rusqlite, `zip` crate, `tauri-plugin-dialog` Rust API), React 19, TanStack
Query, Vitest (core: node, ui: jsdom), Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-15-phase-6d-backup-trash-packaging-design.md` (approved 2026-12-15)

## Global Constraints

- Offline: no network use in anything this round adds.
- The current library is never modified or deleted by a backup, restore or move; restore and move build a new folder, check it, then switch (spec §4, §5.4, §7).
- Rust writes files only to paths granted in this session by a Rust-run dialog (save file, open file, pick folder), to the configured auto-backup folder, to the library itself, or (debug builds only) to E2E override paths.
- E2E overrides (`ARMORY_APPDATA_DIR`, `ARMORY_PICK_SAVE`, `ARMORY_PICK_OPEN`, `ARMORY_PICK_FOLDER`, existing `ARMORY_LIBRARY_DIR`, `ARMORY_EXPORT_PATH`) work only when `cfg!(debug_assertions)`.
- Backup names: manual `Armory Codex backup YYYY-MM-DD.zip` (same day: `… YYYY-MM-DD (2).zip`), automatic `Armory Codex auto-backup YYYY-MM-DD.zip`; written as `<name>.partial` then renamed.
- Zip contents: `armory.db` (deflated), `backup.json` (deflated), `media/…` originals and thumbnails (stored); Zip64 on.
- `backup.json`: `{ "format": 1, "app": "0.6.0", "schema": <PRAGMA user_version>, "createdAt": <ISO>, "cards", "pictures", "sources", "mediaBytes" }` (counts of live rows).
- Automatic backups: defaults off until a folder is picked, **Weekly**, keep **4** (choices Daily/Weekly/Monthly; keep 2, 4, 8, 12); only files matching the auto-backup name pattern are ever deleted.
- Auto-backup settings and the library location live in `<app data>/library-location.json` (per PC), not in the library database; "last backup" date lives in the library's `setting` table (`backup.last`).
- Library location file shape: `{ "path"?: string, "previous": string[], "backup": { "folder"?: string, "every": "day"|"week"|"month", "keep": number, "lastError"?: { "at": string, "message": string } } }`.
- Nothing in the Trash empties by itself; the 30-day picture purge stops.
- Delete forever never silently removes what points at the item; confirmation text names the effect.
- Copy rules (spec): "Deleted card", "Deleted source", "Deleted tag", "Deleted collection"; confirmations "Delete 3 cards and 12 pictures forever? This can't be undone."
- Synced-folder warning (move only): "Cloud sync can corrupt a library while the app is writing to it. Keep the library on this PC and send automatic backups to this folder instead." with **Move anyway** / **Cancel**.
- Version 0.6.0 in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`; Tauri and plugin crates and npm packages pinned exactly (`=x.y.z` / `x.y.z`).
- Core may not import react, tauri, ui or platform (ESLint rule). Commit to `main`; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Edits and picture imports while a backup runs** — the zip's database and pictures agree: every picture row in the zipped `armory.db` has its file; media cleanup and Delete forever wait for the backup. Pinned in Task 5.
2. **An auto-backup folder holding other files** (manual backups, `Armory Codex auto-backup notes.txt`, someone else's zips, a leftover `.partial`) — rotation deletes only exact-pattern auto-backups beyond Keep, plus the app's own `.partial` files. Pinned in Task 5.
3. **Restoring a backup from an older app version** (lower `schema`, needs migrations) restores and migrates with the pre-migration snapshot; **from a newer version** it's refused before anything is written. Pinned in Task 6.
4. **Delete forever of a source still named by a picture in the Trash** (foreign key `card_media.source_id`) and **of a card other cards link to** — no foreign-key error; links and citations read "Deleted card"/"Deleted source". Pinned in Task 2.
5. **Paths with spaces, non-ASCII letters and OneDrive** (`C:\Users\Miche\OneDrive\Документы\Armory Codex`) for backup folder, backup file and move target — all work; only the move warns about sync. Pinned in Task 4 (Rust) and Task 6.

---

## File Structure

- `src/core/trash/trash-repo.ts` — Trash listing, restore, delete forever, empty (new). `src/core/trash/kinds.ts` — the kinds and their tables (new).
- `src/core/library/host.ts` — `LibraryHost` port and types (new). `src/core/library/backup.ts` — manifest, file list, backup run, auto-backup plan (new). `src/core/library/restore.ts` — inspect, restore, move (new). `src/core/library/synced.ts` — synced-folder test (new).
- `src/platform/tauri/tauri-library-host.ts` (new); `tests/helpers/fake-library-host.ts` (new).
- `src-tauri/src/library.rs` — location file, grants, dialogs, restart, previous folders (new). `src-tauri/src/backup.rs` — zip write/inspect/extract, library copy and check, jobs and progress (new).
- `src/ui/trash/TrashPage.tsx` (new); `src/ui/settings/LibrarySection.tsx` (new); sidebar, App routes, labels for deleted things (modify).
- Phase 5 leftovers: files named in Tasks 8–9.

---

### Task 1: Trash — list and restore

**Files:**
- Create: `src/core/trash/kinds.ts`, `src/core/trash/trash-repo.ts`
- Modify: `src/core/repo/index.ts` (add `trash: TrashRepo`), repos lacking `restore` (`collection-repo.ts`, `tag-repo.ts`, `smart-repo.ts`, `graph-repo.ts`, `relation-repo.ts` type restore, `choice-repo.ts` list restore)
- Test: `tests/unit/trash/trash-list.test.ts`

**Interfaces:**
- Produces:
  - `type TrashKind = 'card' | 'picture' | 'source' | 'collection' | 'smart' | 'tag' | 'comparison' | 'layout' | 'relation' | 'relationType' | 'choiceList'`
  - `type TrashItem = { kind: TrashKind; id: string; label: string; detail: string; deletedAt: string; typeKey?: string; mediaUrl?: string }` — `detail`: picture → its card's name; relation type → "and 14 relations"; relation → "Tiger II → developed from → Tiger I".
  - `type TrashFilter = { group?: 'all' | 'cards' | 'pictures' | 'sources' | 'other'; q?: string }`
  - `TrashRepo.list(f?: TrashFilter): Promise<TrashItem[]>` (newest first); `TrashRepo.count(): Promise<number>`; `TrashRepo.restore(items: { kind: TrashKind; id: string }[]): Promise<void>`

- [ ] **Step 1: Write the failing tests** (`trash-list.test.ts`):
  - `lists everything the owner deleted, newest first` — delete a card, a picture (via `media.remove`), a source, a collection, a smart collection, a tag, a comparison, a layout, a relation, a relation type with 2 relations, an unused choice list (clock advancing 1 min each); `list()` returns 11 items in reverse order with the kinds above; the relation type's `detail` is `'and 2 relations'`; the type's 2 relations are **not** listed separately.
  - `leaves out side effects and sample data` — deleting a collection doesn't list its memberships; `maintenance` "Delete sample data" lists nothing.
  - `filters by group and text` — `list({ group: 'cards' })` only cards; `list({ q: 'tig' })` matches "Tiger II" (folded).
  - `restores a card with its gallery, tags, memberships and relations` — card with a picture, a tag, a collection membership and a relation, deleted with `cards.remove`; `restore([{kind:'card', id}])` → `cards.get` live, `media.gallery` has the picture, `tags`/`collections`/`relations` as before.
  - `restores a picture and its card together` — picture removed, then its card deleted; restoring the picture brings both back; the picture isn't made cover when the card has one.
  - `restores a relation type with its relations`; `restores a tag with its card links` (same `deleted_at` rule as the existing removes).
- [ ] **Step 2: Run** `npx vitest run tests/unit/trash/trash-list.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** `kinds.ts` (per kind: table, label SQL, detail SQL, group) and `TrashRepo` in `trash-repo.ts`; `list` is one `UNION ALL` over the kinds' tables `WHERE deleted_at IS NOT NULL AND is_sample = 0` (where the column exists); side-effect rows are excluded because they're never in the kinds list; restore of a cascading kind restores the rows deleted with the **same `deleted_at`** (how `collection`, `tag` and `relationType` removes already stamp them). Add missing `restore` methods to the repos listed and call them from `TrashRepo.restore`, inside one transaction. Card restore goes through `cards.restore` (re-index).
- [ ] **Step 4: Run** the test → PASS; `npx vitest run tests/unit/repo` → PASS.
- [ ] **Step 5: Commit** `feat(trash): list and restore everything deleted`

### Task 2: Trash — delete forever, empty, and what points at a purged item

**Files:**
- Modify: `src/core/trash/trash-repo.ts`, `src/core/repo/media-repo.ts` (stop the 30-day purge: `cleanup` no longer deletes `card_media` rows by age; it still removes files and `media` rows no `card_media` row uses), `src/core/repo/comparison-repo.ts` (columns of purged cards left out — check existing rule holds for a missing row)
- Test: `tests/unit/trash/trash-purge.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `TrashRepo.impact(items): Promise<{ cards: number; pictures: number; other: number; linkedFrom: number; citations: number; smart: number }>`; `TrashRepo.purge(items): Promise<void>`; `TrashRepo.empty(): Promise<void>`; `TrashRepo.size(): Promise<{ items: number; mediaBytes: number }>` (bytes of files only Trash pictures use).

- [ ] **Step 1: Write the failing tests:**
  - `deletes a card forever with everything hanging off it` — after `purge`, no rows for the card in `card`, `card_media`, `relation`, `card_tag`, `collection_card`, `card_index`, `citation_index`, `card_ref` (from it); `media.cleanup()` then removes its unshared file.
  - `keeps links to a purged card in other cards` — card B links to A (reference field); purge A; B's value still holds A's id; `cards.get(A, {includeDeleted:true})` is null.
  - `deletes a source forever even when a picture in the Trash names it (Review Focus 4)` — picture with `sourceId`, picture removed, source removed; `purge([{kind:'source'}])` resolves (no FK error); the picture's `sourceId` is null; a value citing the source keeps its citation.
  - `counts what a purge affects` — `impact` for a source cited on 6 values returns `citations: 6`; for a card linked from 2 cards `linkedFrom: 2`; for a tag used in 1 smart collection `smart: 1`.
  - `empties everything` — `empty()` then `list()` is `[]`.
  - `no longer purges removed pictures after 30 days` — remove a picture, `cleanup(now + 31 days)`; it is still in `list()` and restorable.
  - `waits while the maintenance lock is held` — `purge` called while `repos.maintenanceLock.run(...)` holds an unresolved promise resolves only after it's released (Task 5's backups hold this lock).
- [ ] **Step 2: Run** `npx vitest run tests/unit/trash/trash-purge.test.ts` → FAIL.
- [ ] **Step 3: Implement** `impact`, `purge` (one transaction per call; per kind, delete dependents then the row; null `card_media.source_id` and `card.cover_media_id` that point at purged rows), `empty`, `size`; remove the age-based purge from `MediaRepo.cleanup`; `purge`/`empty`/`cleanup` run inside `repos.maintenanceLock.run(fn)` — a small async mutex in `src/core/library/lock.ts`: `class ExclusiveLock { run<T>(fn: () => Promise<T>): Promise<T> }`, exported on `Repositories` as `maintenanceLock`.
- [ ] **Step 4: Run** the test and `npx vitest run tests/unit` → PASS (fix any old test that pinned the 30-day purge, ledgering it).
- [ ] **Step 5: Commit** `feat(trash): delete forever and empty the Trash`

### Task 3: Trash page, sidebar, and labels for purged things

**Files:**
- Create: `src/ui/trash/TrashPage.tsx`
- Modify: `src/ui/App.tsx` (route `trash`), `src/ui/shell/Sidebar.tsx` (**Trash** under Settings with count), `src/ui/fields/ReferenceField.tsx` or wherever `useCardLabel(null)` renders (→ "Deleted card"), `src/ui/citations/citations.tsx` (missing source → "Deleted source"), filter chips for smart conditions (missing tag/collection → "Deleted tag"/"Deleted collection"), `src/ui/styles.css`, `src/ui/queries.ts` (`invalidateTrash`; every delete/restore elsewhere invalidates `['trash']`)
- Test: `tests/unit/ui/trash.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces test ids: `nav-trash` (with count), `trash-page`, `trash-filter-<group>`, `trash-search`, `trash-row-<kind>-<id>`, `trash-select-<id>`, `trash-restore`, `trash-delete`, `trash-empty`, `trash-confirm`, `trash-cancel`; `deleted-card-label`, `deleted-source-label`.

- [ ] **Step 1: Write the failing UI tests:**
  - delete a card from its page → `nav-trash` reads `Trash 1` → Trash shows it with "Deleted just now" → Restore → card back in the library, `nav-trash` reads `Trash`.
  - select two cards and a picture → `trash-delete` → dialog reads `Delete 2 cards and 1 picture forever? This can't be undone.` → confirm → rows gone.
  - a source cited on 3 values → Delete forever dialog also reads `Cited on 3 values; those citations will show as “Deleted source”.`; after it, the card's citation popover shows "Deleted source".
  - a card linking to a purged card shows `Deleted card` in that field.
  - Empty Trash asks `Empty the Trash? 4 items will be deleted forever. This can't be undone.`
  - filter `Pictures` and the search box narrow the list.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/trash.test.tsx` → FAIL.
- [ ] **Step 3: Implement** the page (list with checkboxes, per-row Restore/Delete forever, toolbar for the selection, Empty Trash), the sidebar entry, the labels, invalidation.
- [ ] **Step 4: Run** the test, `npx vitest run tests/unit/ui` → PASS; `npx tsc --noEmit -p .`, `npx eslint src tests scripts` clean.
- [ ] **Step 5: Commit** `feat(ui): Trash page and labels for deleted things`

### Task 4: Rust — location file, grants, dialogs, restart

**Files:**
- Create: `src-tauri/src/library.rs`
- Modify: `src-tauri/src/fs.rs` (`resolve_library_dir` reads the location file), `src-tauri/src/lib.rs` (register commands, manage `Grants`), `src-tauri/src/media.rs` (`fs_write_bytes` only to a granted path — Phase 5 leftover 7), `src/platform/tauri/services.ts` (export uses `pick_save`), `tests/e2e/app.ts` (`launchApp({ appData?, pickSave?, pickOpen?, pickFolder? })`)
- Test: Rust unit tests in `library.rs`

**Interfaces:**
- Produces (Tauri commands; all `async`):
  - `pick_save(default_name: String, filter: String /* "png" | "zip" */) -> Option<String>`; `pick_open(filter: String) -> Option<String>`; `pick_folder() -> Option<String>` — each grants the returned path (a folder grant covers files directly inside it). Debug + env `ARMORY_PICK_SAVE`/`ARMORY_PICK_OPEN`/`ARMORY_PICK_FOLDER` return that path without a dialog (and grant it).
  - `config_read() -> LibraryConfig` and `config_set_backup(every: String, keep: u32) -> LibraryConfig`; `config_set_backup_folder(path: Option<String>) -> LibraryConfig` (path must be granted); `config_set_backup_error(err: Option<{at,message}>)`.
  - `library_previous() -> Vec<{ path, bytes, exists }>`; `library_delete_previous(path)` (refuses the current library and folders without `armory.db`).
  - `library_switch(path: String)` — path must be granted or created by Task 6's extract/copy jobs; writes `path`, pushes the old one to `previous`, then `app.restart()`.
  - `app_restart()`.
  - Rust fns: `fn location_file(app_data: &Path) -> PathBuf`; `fn read_config(app_data: &Path) -> LibraryConfig` (missing/broken file → default); `fn write_config(app_data: &Path, c: &LibraryConfig) -> Result<(), String>` (atomic); `fn is_synced_folder(path: &Path, env: &dyn Fn(&str) -> Option<String>) -> bool` (OneDrive/Dropbox/Google Drive/iCloud Drive in the path, or under `OneDrive`, `OneDriveConsumer`, `OneDriveCommercial`); `struct Grants(Mutex<Vec<PathBuf>>)` with `grant`, `is_granted(path)`.
  - App data dir: `ARMORY_APPDATA_DIR` (debug only) else Tauri's `app_data_dir()`. Library dir: `ARMORY_LIBRARY_DIR` (debug only) else config `path` if that folder has `armory.db`, else `<app data>/library` (and `library_info` reports `moved_missing: true`).
  - `library_info() -> { path, bytes, moved_missing: bool, synced: bool }`.

- [ ] **Step 1: Write failing Rust tests:** config round-trip and defaults (`every: "week"`, `keep: 4`); broken JSON → default; `resolve` picks config path only when `armory.db` exists; `is_synced_folder` true for `C:\Users\Miche\OneDrive\Документы\Armory Codex` and `D:\Dropbox\x`, false for `D:\Backups`; grants: a granted folder covers `folder\a.zip` but not `folder\sub\a.zip` nor `folder2\a.zip`; `library_delete_previous` refuses the current library and a folder without `armory.db`.
- [ ] **Step 2: Run** `cd src-tauri && cargo test library` → FAIL.
- [ ] **Step 3: Implement**; dialogs via `tauri_plugin_dialog::DialogExt` (`blocking_save_file`, `blocking_pick_file`, `blocking_pick_folder`) on a blocking thread; release builds ignore every `ARMORY_*` variable.
- [ ] **Step 4: Run** `cargo test` → PASS; `npm run test:e2e -- phase5` → PASS (export now uses `pick_save` with the `ARMORY_EXPORT_PATH` override kept as the debug path).
- [ ] **Step 5: Commit** `feat(app): library location file, granted paths and dialogs in Rust`

### Task 5: Backups — zip writer, manual and automatic

**Files:**
- Create: `src-tauri/src/backup.rs`, `src/core/library/host.ts`, `src/core/library/backup.ts`, `src/core/library/lock.ts` (if not made in Task 2), `src/platform/tauri/tauri-library-host.ts`, `tests/helpers/fake-library-host.ts`
- Modify: `tests/helpers/test-db.ts` (`makeTestRepos({ host?: LibraryHost })`), `src-tauri/Cargo.toml` (`zip` pinned exactly, features `deflate` only), `src-tauri/src/lib.rs`, `src/core/bootstrap.ts` (`Platform.host?: LibraryHost`; after the daily snapshot, `void runAutoBackup(...)`), `src/core/repo/index.ts` (`library: BackupService` as `repos.backup`)
- Test: `tests/unit/library/backup.test.ts`, Rust tests in `backup.rs`

**Interfaces:**
- Produces:
  - `type BackupManifest = { format: 1; app: string; schema: number; createdAt: string; cards: number; pictures: number; sources: number; mediaBytes: number }`
  - `type Progress = (done: number, total: number) => void`
  - `interface LibraryHost { pickSave(name: string, filter: 'png' | 'zip'): Promise<string | null>; pickOpen(filter: 'zip'): Promise<string | null>; pickFolder(): Promise<string | null>; config(): Promise<LibraryConfig>; setBackupFolder(path: string | null): Promise<LibraryConfig>; setBackup(every: 'day' | 'week' | 'month', keep: number): Promise<LibraryConfig>; setBackupError(e: { at: string; message: string } | null): Promise<void>; listFolder(path: string): Promise<{ name: string; bytes: number }[]>; removeInFolder(folder: string, name: string): Promise<void>; writeBackup(dest: string, manifest: () => Promise<BackupManifest>, mediaFiles: () => Promise<string[]>, onProgress: Progress): Promise<{ missing: number }>; inspectBackup(path: string): Promise<BackupManifest | null>; extractBackup(path: string, onProgress: Progress): Promise<{ dir: string; missing: number }>; copyLibrary(dest: string, mediaFiles: string[], onProgress: Progress): Promise<void>; checkLibrary(dir: string): Promise<{ ok: boolean; schema: number; error?: string }>; switchLibrary(dir: string): Promise<void>; previous(): Promise<{ path: string; bytes: number; exists: boolean }[]>; deletePrevious(path: string): Promise<void>; info(): Promise<{ path: string; bytes: number; movedMissing: boolean }>; cancel(): void }`
  - `type LibraryConfig = { path?: string; previous: string[]; backup: { folder?: string; every: 'day' | 'week' | 'month'; keep: number; lastError?: { at: string; message: string } } }`
  - `backupName(kind: 'manual' | 'auto', day: string, existing: string[]): string`; `isAutoBackupName(name: string): string | null` (returns the date); `planAutoBackup(files: string[], now: Date, every, keep): { due: boolean; remove: string[] }` (remove = oldest matching beyond keep **after** the new one, plus `Armory Codex*.zip.partial`); `mediaFileList(db: SqlDriver): Promise<string[]>` (originals + `mediaRelPath` thumb/view, deduped, from rows of `media` used by any `card_media`, deleted or not); `makeManifest(db, app: string, now): Promise<BackupManifest>`
  - `BackupService.backupNow(onProgress): Promise<{ path: string; manifest: BackupManifest } | null>` (null = cancelled the dialog); `BackupService.runAutoBackup(now): Promise<'skipped' | 'done' | 'failed'>`; `BackupService.lastBackup(): Promise<string | null>` (`setting` `backup.last`); both runs hold `repos.maintenanceLock` and write `backup.last` on success.
  - Rust commands: `backup_begin(dest, job)` (DB copy with the backup API into a temp file beside `dest`; `dest` must be granted or inside the configured backup folder), `backup_finish(job, manifest_json, media_files)` (zip + rename), `backup_inspect(path)`, `backup_extract(path, job) -> { dir, missing }` (extracts into `<library parent>/library-restored-YYYY-MM-DD[ (n)]`), `library_copy(dest, media_files, job)`, `library_check(dir) -> { ok, schema, error }` (opens read-only, `PRAGMA integrity_check`, `user_version`), `job_cancel(job)`; progress via event `job-progress { job, done, total }`. `TauriLibraryHost.writeBackup` calls `backup_begin`, then evaluates `manifest()` and `mediaFiles()`, then `backup_finish`.

- [ ] **Step 1: Write failing core tests** (`backup.test.ts`, fake host records calls):
  - `names backups` — `backupName('manual','2026-12-15',[])` → `Armory Codex backup 2026-12-15.zip`; with it existing → `Armory Codex backup 2026-12-15 (2).zip`; `isAutoBackupName('Armory Codex auto-backup 2026-12-15.zip')` → `'2026-12-15'`; `isAutoBackupName('Armory Codex auto-backup notes.txt')` → null.
  - `plans automatic backups (Review Focus 2)` — files = 5 auto-backups (weekly, newest 3 days old), 2 manual backups, `Armory Codex auto-backup notes.txt`, `holiday.zip`, `Armory Codex auto-backup 2026-11-01.zip.partial`; weekly → `due: false`; 8 days later → `due: true`, `remove` = the 2 oldest auto-backups and the `.partial` only.
  - `writes the manifest counts` — 3 live cards, 1 deleted, 2 pictures, 1 source → `{ cards: 3, pictures: 2, sources: 1, schema: <current> }`.
  - `lists picture files with thumbnails` — a 4000×3000 JPEG row → original, `thumbs/<sha>_320.jpg`, `thumbs/<sha>_1600.jpg`; a 200×100 PNG → original only; a picture in the Trash is included.
  - `includes pictures imported during the backup (Review Focus 1)` — the fake host's `writeBackup` imports a picture, then takes its DB copy, then calls `mediaFiles()`; the new picture's file is in the list (the host evaluates both thunks only after the DB copy exists).
  - `holds Delete forever and cleanup until the backup ends` — `trash.purge` started during `backupNow` finishes after it.
  - `runs an automatic backup when due and rotates` — folder configured, due → `writeBackup` to `<folder>/Armory Codex auto-backup 2026-12-15.zip`, then `removeInFolder` for the planned names, `backup.last` set, `lastError` cleared.
  - `records a missing folder` — `listFolder` rejects → `'failed'`, `setBackupError({ at, message: 'The folder D:\\Backups isn’t available.' })`.
  - `does nothing without a folder` → `'skipped'`, no host writes.
- [ ] **Step 2: Write failing Rust tests:** `backup_begin` + `backup_finish` to a temp dir makes a zip whose `armory.db` opens and passes `integrity_check`, whose `media/aa/<sha>.jpg` entry is `Stored` and byte-equal, whose `backup.json` round-trips; the final name appears only after completion (a forced error mid-write leaves only `.partial`, which is then deleted); `backup_extract` of that zip restores the same files; a zip without `backup.json` → error "Not an Armory Codex backup"; a file over 4 GB isn't needed — assert `large_file(true)` is set via a unit on the options builder.
- [ ] **Step 3: Run** `npx vitest run tests/unit/library/backup.test.ts` and `cd src-tauri && cargo test backup` → FAIL.
- [ ] **Step 4: Implement** the pure functions, `BackupService`, the fake host, the Rust module and `TauriLibraryHost` (maps each method to its command; `onProgress` via `listen('job-progress')` filtered by a job id it generates; `cancel` calls `job_cancel`).
- [ ] **Step 5: Run** both test commands → PASS; `npx vitest run tests/unit` → PASS.
- [ ] **Step 6: Commit** `feat(backup): zip backups, manual and automatic`

### Task 6: Restore and move

**Files:**
- Create: `src/core/library/restore.ts`, `src/core/library/synced.ts`
- Modify: `src/core/repo/index.ts` (BackupService gains restore/move or a sibling `repos.libraryOps`), `tests/helpers/fake-library-host.ts`
- Test: `tests/unit/library/restore.test.ts`

**Interfaces:**
- Consumes: Task 5 host and types; `MIGRATIONS` max version from `src/core/db/migrations`.
- Produces:
  - `type RestoreCheck = { ok: true; manifest: BackupManifest; current: { cards: number } } | { ok: false; reason: 'not_backup' | 'newer' | 'damaged'; message: string }`
  - `inspectRestore(path): Promise<RestoreCheck>` — messages: `This file isn’t an Armory Codex backup.`, `This backup was made by a newer version of Armory Codex (schema N). Update the app first.`, `This backup is damaged and can’t be restored.`
  - `restore(path, onProgress, opts?: { acceptMissing?: boolean }): Promise<{ missing: number } | 'switched'>` — extract, `checkLibrary`, refuse when `schema > max`, return `{ missing }` (> 0) unless `acceptMissing`, else `switchLibrary(dir)` (migrations then run at the next start through `bootstrap`, which takes the pre-migration snapshot).
  - `isSyncedPath(path: string): boolean` (TS mirror of the Rust rule, for the warning before the copy starts).
  - `moveLibrary(dest, onProgress): Promise<void>` — copies (Task 5 `copyLibrary`), `checkLibrary(dest)`, `switchLibrary(dest)`; on failure removes nothing from the current library and reports the error.

- [ ] **Step 1: Write failing tests:**
  - `refuses a backup from a newer version before writing anything (Review Focus 3)` — manifest `schema: max+1` → `{ ok: false, reason: 'newer' }`; `extractBackup` never called.
  - `restores an older backup` — manifest `schema: max-1`, check ok → `switchLibrary(dir)` called once.
  - `stops on missing pictures until the owner accepts` — extract reports `missing: 3` → returns `{ missing: 3 }`, no switch; with `acceptMissing` → switches.
  - `refuses a damaged backup` — `checkLibrary` `{ ok: false }` → throws `This backup is damaged and can’t be restored.`; no switch.
  - `moves the library` — `copyLibrary` to `C:\Users\Miche\OneDrive\Документы\Armory Codex` then check then switch (Review Focus 5).
  - `stays put when the copy fails` — `copyLibrary` rejects → error surfaced; no switch.
  - `knows synced folders` — `isSyncedPath` true for the OneDrive and `D:\Dropbox\x` paths, false for `D:\Backups`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/library/restore.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(backup): restore from a backup and move the library`

### Task 7: Settings → Library & backup

**Files:**
- Create: `src/ui/settings/LibrarySection.tsx`
- Modify: `src/ui/settings/SettingsView.tsx` (first section), `src/ui/App.tsx` / `src/main.tsx` (startup notice for a failed automatic backup: toast once per `lastError.at`, action **Open Settings**), `src/ui/styles.css`
- Test: `tests/unit/ui/library-settings.test.tsx`

**Interfaces:**
- Consumes: `repos.backup`, `LibraryHost` (reached through repos; tests pass the fake host via `makeTestRepos({ host })`).
- Produces test ids: `library-path`, `library-size`, `library-show`, `library-move`, `move-warning`, `move-anyway`, `backup-now`, `backup-progress`, `backup-cancel`, `backup-done`, `backup-last`, `auto-backup-toggle`, `auto-backup-folder`, `auto-backup-change`, `auto-backup-every`, `auto-backup-keep`, `auto-backup-error`, `restore-backup`, `restore-summary`, `restore-confirm`, `restore-error`, `previous-folder-<i>`, `previous-delete-<i>`, `trash-size`.

- [ ] **Step 1: Write failing UI tests:**
  - shows the path and `Last backup: never`; **Back up now…** → progress `Backing up… 1 of 2 pictures` → `Backed up 3 cards and 2 pictures (… MB) to …` with Show in folder; `Last backup: 15 Dec 2026`.
  - turning on automatic backups with no folder asks for one (fake `pickFolder`); cancelling the dialog leaves it off; Every and Keep selects save to the config.
  - a recorded `lastError` shows `Last automatic backup failed on 15 Dec 2026: the folder D:\Backups isn’t available.`
  - Restore → summary `Backup from 15 Dec 2026: 3 cards, 2 pictures. Your current library (4 cards) will be kept in its folder; the app will switch to the restored library and restart.` → Restore calls `switchLibrary`; a newer backup shows its refusal text.
  - Move to a OneDrive path shows the sync warning; Move anyway proceeds; a plain path doesn't warn.
  - previous folders listed with size; Delete asks `Delete the old library folder at …? 6.1 GB. This can't be undone.`
  - **Cancel** during Back up now calls `host.cancel()` and shows `Backup cancelled.`; Back up now is disabled while one runs.
  - `trash-size` reads `Trash: 4 items, 12 MB` (Task 2 `size()`).
  - `info().movedMissing` shows `Your library was moved to a folder that isn’t available.` with **Locate…** (pickFolder; switches only when the folder holds `armory.db`, else `That folder doesn’t hold an Armory Codex library.`).
  - the startup notice for a `lastError` shows once per `lastError.at` (a second render with the same error shows none).
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/library-settings.test.tsx` → FAIL.
- [ ] **Step 3: Implement**; before `switchLibrary`, flush `pendingSaves`.
- [ ] **Step 4: Run** → PASS; `npx vitest run tests/unit/ui`, `tsc`, `eslint` clean.
- [ ] **Step 5: Commit** `feat(ui): Settings → Library & backup`

### Task 8: Phase 5 leftovers in core and UI (2, 3, 4, 5, 6, 10, 11)

**Files:** `src/ui/citations/SourcesPage.tsx` + `src/core/repo/source-repo.ts` (2), `src/ui/card/CardView.tsx`/`Section.tsx` hide-empty rule (3), `src/core/repo/maintenance-repo.ts` + `src/ui/settings/SettingsView.tsx` (4), `src/ui/gallery/useAnnotation.ts` (5), `src/core/annotation/linked.ts` (6), `src/ui/citations/citations.tsx` + `source-repo.ts` (10), `src/ui/gallery/Viewer.tsx` (11)
**Test:** `tests/unit/core/phase5-leftovers.test.ts`, `tests/unit/ui/phase5-leftovers.test.tsx`

- [ ] **Step 1: Write failing tests**, one per item:
  - (2) a source cited by a deleted card: "Cited N times" equals the "Cited by" list length.
  - (3) a cleared field with a citation is empty for Hide empty (field hidden).
  - (4) `maintenance.sampleImpact()` returns `ownPictures: 3` when the owner added 3 pictures to sample cards; the dialog text ends `…and 3 pictures you added to sample cards.`
  - (5) `saveAnnotation` rejecting shows `Couldn’t save the drawing.` with **Try again**, which saves on retry; the shapes stay.
  - (6) a calculated label whose inputs are empty reads `—`, not "no longer exists".
  - (10) a citation save that fails after creating a source leaves no new source (`sources.createAndCite(cardId, at, input)` in one transaction).
  - (11) remove a picture that was cover, pick another cover, Undo → the picture is back, the new cover stays.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Fix each.**
- [ ] **Step 4: Run** → PASS; full `npx vitest run` → PASS (known load flakes aside; name any).
- [ ] **Step 5: Commit** `fix: Phase 5 leftovers in sources, cards, sample data, drawings and undo`

### Task 9: Phase 5 leftovers in the platform (1, 7, 8, 9, 12)

**Files:** the flaky graph test and its subject in `src/core/graph` or `src/ui/graph` (1); `src-tauri/src/media.rs` (7 done in Task 4 — add its test here if not; 8 temp-file cleanup at start; 9 size check before reading); `src/platform/node/node-media.ts` mirror for 9; `src-tauri/Cargo.toml`, `package.json` (12)
**Test:** Rust tests in `media.rs`; the graph test run 20 times

- [ ] **Step 1: Write failing tests:** Rust — `import_path` of a 150 MB sparse file errors `Larger than 100 MB` without reading it (assert via a reader that panics past the header, or file metadata check order); `cleanup_temp(media_dir)` removes `*.tmp` files older than 1 hour and keeps newer ones; `fs_write_bytes` to an ungranted path errors `Not a path you picked`.
- [ ] **Step 2: Run** `cargo test media` → FAIL. Run the flaky graph test 20 times: `npx vitest run <file> --repeat 20` (or a loop) → note the failure rate.
- [ ] **Step 3: Fix:** size check first; temp cleanup called from `library_dir`; find the graph flake's cause (timing/ordering) and make the test deterministic without weakening its assertion; pin `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri` and `@tauri-apps/*` to the exact versions in `Cargo.lock`/`package-lock.json`.
- [ ] **Step 4: Run** `cargo test`, the graph test ×20 → all pass.
- [ ] **Step 5: Commit** `fix: Phase 5 leftovers in the platform`

### Task 10: Installer, version, icon, README

**Files:** `src-tauri/tauri.conf.json` (`version` 0.6.0; `bundle.windows.nsis`: `installMode: "currentUser"`, `languages: ["English"]`, no "delete app data" on uninstall — use a custom NSIS uninstall hook or template that never removes `%APPDATA%\com.armorycodex.desktop`), `package.json`, `src-tauri/Cargo.toml` (0.6.0), `src-tauri/icons/*` (only if they're the Tauri placeholders: compare SHA-256 with the template icons; if so, generate from a new `src-tauri/icons/source.svg` — stencilled "AC" plate, palette tokens `--gunmetal`/`--olive` hex values from `styles.css` — with `npx tauri icon`), `package.json` script `app:bundle` (`tauri build`), `README.md` (Install section with the SmartScreen note: **More info → Run anyway**)
**Test:** build and inspect

- [ ] **Step 1:** `npm run app:bundle` → produces `src-tauri/target/release/bundle/nsis/Armory Codex_0.6.0_x64-setup.exe`.
- [ ] **Step 2:** Inspect the generated NSIS script (`src-tauri/target/release/nsis/x64/installer.nsi`) — no `RMDir /r` of the app data folder on uninstall; `RequestExecutionLevel user`.
- [ ] **Step 3:** Install it on this PC (`/S` silent to a temp `/D=`), launch once, confirm the window opens on the existing library, uninstall silently, confirm `%APPDATA%\com.armorycodex.desktop\library\armory.db` still exists. Record in the ledger.
- [ ] **Step 4: Commit** `build: per-user installer 0.6.0`

### Task 11: End-to-end

**Files:** `tests/e2e/phase6d.spec.ts`, `tests/e2e/app.ts` (options from Task 4)

- [ ] **Step 1: Write the E2E test** (`launchApp({ appData, pickSave, pickOpen, pickFolder })`, all under a temp dir):
  1. Load samples; add a picture to one card (as Phase 5's spec does).
  2. Settings → Back up now (pickSave → `<tmp>/out/Armory Codex backup.zip`) → `backup-done` visible; the file exists.
  3. Delete a card → Trash shows it → Restore → back in the library; delete it again → Delete forever → confirm → gone.
  4. Restore from backup (pickOpen = the zip) → summary → Restore → app restarts (reconnect via `launchApp`'s reconnect helper) → the card deleted forever in step 3 is back, its picture shows (thumbnail loads, `naturalWidth > 0`).
  5. Turn on automatic backups (pickFolder = `<tmp>/auto`) → close → relaunch with the same appData → `<tmp>/auto/Armory Codex auto-backup <today>.zip` exists.
  6. Move library (pickFolder = `<tmp>/moved library`) → restart → same card count; `library-path` shows the new path; previous folder listed.
- [ ] **Step 2: Run** `npm run test:e2e -- phase6d` → PASS; then the full `npm run test:e2e` in the background → all pass.
- [ ] **Step 3: Commit** `test(e2e): Phase 6 Round D backup, Trash and move`

---

After the last task: whole-branch review, fix pass, CHANGELOG `[0.6.0]` section (Rounds A–D move out of `[Unreleased]`), README status "Phase 6 done", tag `v0.6.0-phase6`, push with the tag.
