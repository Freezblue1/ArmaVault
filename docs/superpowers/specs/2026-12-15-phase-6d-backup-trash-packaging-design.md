# Phase 6, Round D — Backup, Trash, library location, installer, Phase 5 leftovers — Design

Date: 2026-12-15
Status: approved by the owner 2026-12-15 (builder check done the same day; its three questions settled as the builder's calls in §5.1, §6.1, §6.3)
Parent design: `2026-12-02-armory-codex-design.md` (§6.2 storage location and snapshots, §6.3 soft
delete and "Purge only from Trash (phase 6)", §10 phase 6 scope)

Phase 6 rounds: A comparison, units, theme (done) · B custom types, fields, choice lists (done) ·
C Wikipedia/Wikidata import (done) · **D backup archive, Trash, relocation, packaging, Phase 5
minors**. Round D is the last round; the `v0.6.0-phase6` tag follows it.

## 1. Intent

The library is years of the owner's reading and typing. Today it lives in one folder on one disk:
the daily snapshots sit next to it and leave out the pictures, so a dead drive or a replaced PC
loses everything. Deleting is the other gap: a deleted card can only come back through the Undo
notice in its first seconds, and deleted pictures, sources and collections never come back.

This round makes the library safe to keep and easy to move:
- **Backups** that hold everything (database and pictures), made by hand or automatically into a
  folder of the owner's choosing (OneDrive, a USB stick, a second drive), and a way to restore one.
- **A Trash** where everything deleted waits until the owner restores it or deletes it for good.
- **Moving the library folder** elsewhere.
- **A Windows installer**, so the app is installed like any other program.
- **The 12 small problems deferred from Phase 5.**

How the owner shaped this round (2026-12-15): asked to start Round D and chose **automatic backups
as well as manual ones** ("Automatic too"). The rest was proposed by the builder in the same
message and taken as a whole; every call not quoted as the owner's is listed in §11 for the owner
to override.

## 2. Goals, non-goals, anti-goals

**Goals**
- One-file backups (`.zip`) with the database and every picture, made on demand or automatically.
- Restore from a backup without losing the library it replaces.
- A Trash for everything the owner can delete, with Restore, Delete forever and Empty Trash.
- Move the library to another folder, safely.
- An installer: Armory Codex 0.6.0, installed per user, no admin rights needed.
- The 12 Phase 5 deferred minors fixed (§8).

**Non-goals**
- Cloud sync, or backups to an online service through its API. A synced folder chosen by the owner
  is how a backup leaves the PC.
- Encryption or password-protected backups.
- Merging two libraries, or restoring only some cards from a backup.
- Code signing (needs a paid certificate, about $200–400 a year), auto-update, a Microsoft Store
  package, a portable build.
- Card types, sections and fields in the Trash: Round B's type editor already restores those
  ("Deleted fields", "Deleted sections").

**Anti-goals** (failure even if it technically works)
- Any step that can leave the owner with no working library: a restore, a move or an uninstall that
  deletes or overwrites the current library before the new one is known to be good.
- A backup that looks finished but can't be restored (partial file, missing pictures).
- Automatic backups that fill a disk, or delete files that aren't the app's own backups.
- Something deleted for good without the owner asking for it in so many words.
- The live database inside a cloud-synced folder without a warning.
- Slowing down app start: automatic backups run after the library is open, in the background.

## 3. Constraints

- Offline. Backups, restore and moving touch only local paths the owner picks in a Windows dialog
  (the owner may pick a OneDrive folder; the app never talks to OneDrive itself).
- Expected scale (parent §11): up to ~5,000 cards and ~50,000 pictures; a full backup can be several
  GB. Long jobs show progress and never block the UI thread.
- Pictures are stored once by content hash (`media/<aa>/<sha256>.<ext>`); the database holds rows
  only. A backup is the database plus the files its `media` rows point to.
- The database is SQLite in WAL mode with one Rust connection; a consistent copy comes from the
  SQLite backup API (`db_backup`), never from copying `armory.db` while open.
- Tests run without the real app data folder: `ARMORY_LIBRARY_DIR` keeps overriding the library
  location, and new environment overrides follow the same rule (E2E only, ignored in release builds
  where they could be abused).
- Windows 11, WebView2 already present.

## 4. Approaches

**Backup format** — (a) **a `.zip` with `armory.db`, `media/…` and `backup.json`** (chosen): one
file, opens in Explorer, easy to copy to a stick or a cloud folder; pictures (already-compressed
JPEG/PNG/WebP) are stored without recompression so writing is fast. (b) A folder copy: no packing,
but thousands of loose files are slow to sync and easy to half-copy. (c) A custom format: no
benefit over zip.

**Restore and move** — (a) **build the new library in a new folder, check it, then point the app
at it and restart** (chosen for both): the current library is never touched, so any failure leaves
the owner where they started; the old folder stays until the owner deletes it from Settings.
(b) Overwrite the library in place: fewer files left behind, but a crash mid-way destroys the only
copy. (c) Restore while running, by closing and reopening the connection: avoids a restart, but every
cached query and open screen would show the old data.

**Where the library location is kept** — (a) **a small `library-location.json` in the app data
folder**, read by Rust at start (chosen): the database can't hold its own location. (b) The
Windows registry: harder to test and to reset by hand.

**Trash** — (a) **one page listing soft-deleted rows of every kind**, using the `deleted_at` columns
that already exist (chosen): no schema change for deleting; "Delete forever" is the only new kind
of write. (b) A separate trash table copying deleted rows: duplicate data, no gain.

## 5. Backups

### 5.1 What a backup is

`Armory Codex backup 2026-12-15.zip` (a second one the same day: `… 2026-12-15 (2).zip`), holding:
- `armory.db` — a consistent copy made with the SQLite backup API (WAL checkpointed into it).
- `media/<aa>/<sha256>.<ext>` — every picture file referenced by a `media` row, including pictures
  in the Trash (they can still be restored after a restore), and `media/thumbs/…`, the small copies
  the app shows (the page has no fallback to the original, so a backup without them would show
  broken pictures after a restore).
- `backup.json` — `{ format: 1, app: "0.6.0", schema: <user_version>, createdAt, cards, pictures,
  sources, mediaBytes }`, the counts of live (not deleted) rows.

Writing goes to `<name>.zip.partial` and is renamed to `.zip` only after the last byte is flushed,
so a backup interrupted by a crash or a pulled USB stick is never mistaken for a good one. Leftover
`.partial` files from the app are deleted at the next backup into that folder.

Pictures are stored uncompressed (zip "stored"); `armory.db` and `backup.json` are deflated.
Zip64 is used so backups over 4 GB work.

### 5.2 Back up now

Settings → **Library & backup** → **Back up now…** opens a Save dialog (default name as above, last
folder used remembered). Progress shows as "Backing up… 1,204 of 8,310 pictures" with **Cancel**
(cancel removes the `.partial`). On success: "Backed up 412 cards and 8,310 pictures (6.1 GB) to
…" with **Show in folder**. The rest of the app stays usable while it runs; a second backup can't
start until the first ends.

### 5.3 Automatic backups (the owner's choice)

In the same Settings section:
- **Automatic backups**: off by default until a folder is picked; turning it on asks for the folder.
- **Folder**: shown with **Change…**. A folder inside OneDrive, Dropbox or Google Drive is fine here
  (that is the point) and gets no warning.
- **How often**: Daily, **Weekly** (default), Monthly.
- **Keep**: the last **4** (choices 2, 4, 8, 12).

At start, after the library is open and the daily snapshot is taken, the app checks the folder: if
the newest automatic backup there is older than the interval (or there is none), it starts one in
the background. Automatic backups are named `Armory Codex auto-backup 2026-12-15.zip`; after a
successful one, the oldest files **matching that exact pattern** beyond the Keep count are deleted.
Nothing else in the folder is ever touched, including manual backups.

When the folder isn't there (USB stick unplugged, drive letter changed) or the write fails, the
backup is skipped and Settings shows "Last automatic backup failed on 15 Dec 2026: the folder
D:\Backups isn't available." A small notice at start says the same once per failure, with **Open
Settings**. The app retries at the next start.

Settings also shows **Last backup**: the date of the newest backup of either kind that this library
made, read from a setting the app writes after each successful backup.

### 5.4 Restore from a backup

**Restore from backup…** picks a `.zip`. The app reads `backup.json` and shows: "Backup from 15 Dec
2026: 412 cards, 8,310 pictures. Your current library (420 cards) will be kept in its folder; the
app will switch to the restored library and restart." with **Restore** / **Cancel**.

Refused with a reason: not an Armory Codex backup (no `backup.json`, or `format` unknown); made by
a newer app (`schema` above this app's); damaged (zip errors, `PRAGMA integrity_check` fails on the
extracted database, or a picture listed in the database is missing from the zip — reported as a
count, and the owner may restore anyway).

Restoring extracts into a new folder beside the current library:
`<parent of library>\library-restored-2026-12-15`, checks it as above, runs migrations on it if it
is from an older version (the usual pre-migration snapshot is taken first), then switches the library
location (§7.2) and restarts. Settings then lists the previous library under **Previous library
folders** (§7.3).

## 6. Trash

### 6.1 What is in it

Everything with a `deleted_at` that the owner deleted, one list, newest first:
- **Cards** (name, type icon, "Deleted 3 days ago").
- **Pictures** (thumbnail, the card it belonged to).
- **Sources**.
- **Collections**, **smart collections**, **tags**, **saved comparisons**, **graph layouts**.
- **Relations** ("Tiger II → developed from → Tiger I"), **relation types** (with the relations the
  type took with it: "Developed from, and 14 relations"), and **choice lists** (only unused lists can
  be deleted, Round B).

Not listed: rows deleted as a side effect of another delete (a collection's memberships, a tag's
card links, a relation type's relations), which come back with their owner; card types, sections,
fields and columns, which have their own restore in Round B's editors; choice items, whose removal
rewrites the cards that used them and is already confirmed as final (Round B's "Remove from N
cards"); sample data deleted with "Delete sample data" (it is purged, as today).

A filter row (All · Cards · Pictures · Sources · Other) and a search box narrow the list. The sidebar
gets **Trash** under Settings, with a count when not empty.

### 6.2 Restore

**Restore** on one item or on a selection. A card comes back with its values, pictures, tags,
collection memberships and relations as they were. A picture comes back to its card's gallery (not
as the cover unless the card has none). A picture whose card is also in the Trash restores the card
with it. A deleted card's links in other cards already show "Name (deleted)" and return to normal.

### 6.3 Delete forever and Empty Trash

**Delete forever** (one item or a selection) and **Empty Trash** (everything) ask first, saying what
goes and that it can't be undone: "Delete 3 cards and 12 pictures forever? This can't be undone."
Deleting forever removes the rows for good, with everything that hangs off them (a card's gallery
entries, relations, tags, memberships, search index rows); picture files no other card uses are
removed by the existing media cleanup. Nothing that points at the deleted item is silently
removed; the confirmation says what is affected ("Cited on 6 values; those citations will show as
'Deleted source'"):
- **A card**: values on other cards that link to it stay and show "Deleted card". Relations to it go
  with it. A saved comparison leaves its column out (Round A's rule for a card gone for good).
- **A source**: citations of it stay and show "Deleted source". Pictures that named it as their
  source lose that link (the picture stays). Today `card_media.source_id` is a foreign key, so the
  link is cleared in the same transaction, as "Delete sample data" already does.
- **A tag or collection**: a smart collection condition that uses it stays, shows "Deleted tag" /
  "Deleted collection" and matches nothing, so the owner sees why the smart collection changed.
- **A picture**: an annotation on it goes with it; a card whose cover it was gets no cover (the
  card page already handles that).
- **A relation type**: its relations go with it.

### 6.4 Nothing empties by itself

Today, removed pictures are deleted for good after 30 days (`MediaRepo.cleanup`, `PURGE_AFTER_MS`).
That automatic purge stops: removed pictures wait in the Trash like everything else. The cleanup
keeps deleting stray files that no row uses. Settings → Library & backup shows the Trash's size so
the owner can see what emptying it would free.

## 7. Library location

### 7.1 Move library…

Settings → Library & backup shows **Library folder** (path, size, **Show in folder**) and **Move…**.
The owner picks a folder; it must be empty or new. When the path is inside OneDrive, Dropbox, Google
Drive or iCloud Drive (by path and by the `OneDrive*` environment variables), a warning says: "Cloud
sync can corrupt a library while the app is writing to it. Keep the library on this PC and send
automatic backups to this folder instead." with **Move anyway** / **Cancel**.

Moving copies the database (backup API) and the picture files, thumbnails included, into the new
folder with progress,
checks the copy (opens it, `integrity_check`, every picture file present with the right size), then
switches the location (§7.2) and restarts. A failure leaves the app on the old folder and removes
the partial copy.

### 7.2 Switching

Rust reads `<app data>\library-location.json` (`{ "path": "…" }`) at start; when it is missing or
the folder is gone, the default `<app data>\library` is used and Settings says the moved library
wasn't found, with **Locate…**. `ARMORY_LIBRARY_DIR` still overrides everything (tests). Switching
writes the file, then restarts the app.

### 7.3 Previous library folders

After a move or a restore, the old folder is listed in Settings with its size and **Delete…**
("Delete the old library folder at …? 6.1 GB. This can't be undone.") and **Show in folder**. The
app remembers these paths in the same JSON file. It never deletes a folder that is the current
library, nor one that doesn't look like a library (no `armory.db`).

## 8. Phase 5 leftovers

1. A graph unit test fails about 1 run in 4 → find the cause and make it deterministic.
2. A source's "Cited N times" can exceed its "Cited by" list → count from the same rows the list
   shows (live cards only).
3. A cleared field that keeps a citation counts as filled under "Hide empty" → filled means it has a
   value.
4. "Delete sample data" also removes the owner's own pictures on sample cards, unannounced → the
   warning names them ("…and 3 pictures you added to sample cards"); they are removed with the
   cards, as now, but the owner is told first.
5. A failed drawing (annotation) save isn't retried or reported → show an error with **Try again**;
   the drawing stays in the editor.
6. A calculated label with empty inputs says "no longer exists" → it says "—" (no value yet).
7. The export command writes to any path the page sends → the Rust side only writes where the owner
   picked in a Save dialog (the dialog's result is held in Rust and checked), plus the E2E override.
8. Temporary files left by a crash during a picture import are never cleaned up → removed at start.
9. A 150 MB picked or pasted file is read in full before it's refused → size checked first.
10. A failed citation save can leave a new source behind → creating the source and citing it happen
    in one transaction.
11. Undo after removing a picture can override a cover picked afterwards → Undo restores the cover
    only if the card's cover is still unset.
12. The dialog plugin's version isn't pinned exactly → pin it (and its npm counterpart) like the
    other Tauri crates.

## 9. Installer

- Tauri's NSIS bundle (already configured), **per-user install** (`installMode: currentUser`, no admin
  prompt), Start menu shortcut, optional desktop shortcut, English.
- Version **0.6.0** in `package.json`, `Cargo.toml` and `tauri.conf.json`.
- WebView2: the installer's default bootstrapper (Windows 11 already has it).
- **Uninstalling never deletes the library.** The uninstaller's "delete application data" option is
  removed (or does not touch `library`, `library-location.json` or any moved library); removing the
  library is left to the owner in Explorer.
- Upgrading by running a newer installer keeps the library and settings.
- Unsigned: Windows SmartScreen shows "Windows protected your PC" on first run; **More info → Run
  anyway**. The README says so.
- The app icon: if the current icons are Tauri's placeholders, a simple Armory Codex icon (a
  stencilled "AC" plate in the app's gunmetal/olive palette) replaces them in all required sizes.
- `npm run app:bundle` builds the installer; the README gets an **Install** section.

## 10. Testing

- Core (Vitest, Node): Trash listing and filters; restore and delete forever for every kind, with what
  hangs off them; "Deleted card" for links to a purged card; automatic backup scheduling and
  rotation (only matching names deleted); backup manifest counts; restore refusals; picture purge
  no longer automatic; each Phase 5 fix that has behaviour.
- Rust: zip writing and reading (stored pictures, deflated database, Zip64 path), `.partial` then
  rename, integrity checks, location file read/write and fallback, synced-folder detection, the
  export path check.
- UI (Vitest, jsdom): Trash page actions and confirmations; Settings → Library & backup states (no
  folder, last backup, failure message, previous folders).
- E2E (real app): back up now → restore into a fresh library → cards and pictures there after the
  restart; automatic backup made at start into an overridden folder; delete a card → Trash →
  restore → delete forever; move the library → restart → same cards. Dialogs are bypassed with E2E-
  only path overrides, as Phase 5's export does.
- The installer is built once and installed on this PC as a final manual check (it can't run in the
  E2E harness).

## 11. Builder's calls (owner may override)

- Zip format with a `backup.json` manifest; pictures stored, database deflated.
- Automatic backups weekly by default, keep 4, run at start in the background; no automatic backup
  until a folder is picked.
- Restore and move build a new folder and switch to it; the old folder stays until deleted from
  Settings.
- The Trash holds cards, pictures, sources, collections, smart collections, tags, saved comparisons,
  graph layouts, relations, relation types and choice lists; nothing empties by itself, which **stops
  today's 30-day picture purge**.
- Deleting forever never silently removes what points at the item: links show "Deleted card",
  citations "Deleted source", smart collection conditions "Deleted tag"/"Deleted collection".
- Backups and moves include the picture thumbnails.
- A synced folder is allowed for the library after a warning, and welcome for backups.
- Per-user, unsigned installer; uninstall keeps the library.
- Phase 5 leftover 4 keeps today's behaviour (pictures on sample cards go with them) and only warns.

## 12. Left to the builder

The Rust zip crate and how progress events reach the page; the Trash page layout and selection
mechanics; how "restart" is done (Tauri's restart API or a relaunch); exact copy for progress and
error messages; how synced folders are detected beyond the names in §7.1; the icon artwork.
