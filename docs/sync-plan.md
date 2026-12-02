# Sync plan (not built yet)

Armory Codex is single-device today. This document describes how a phone app and a sync server
can be added later without reworking the data layer, and which rules the code follows now to
keep that possible.

## What is already in place

- **Stable ids.** Every record id is a UUIDv7 created on the device that made the record. Ids
  never change, so two devices can create records offline without coordination.
- **Timestamps.** Every record has `created_at` and `updated_at` (ISO-8601 UTC with
  milliseconds), always set by the repository layer, never by UI code.
- **Soft deletes.** Deleting sets `deleted_at`. Deleted rows stay in the database and act as
  tombstones, so a delete can be sent to other devices like any other change.
- **One data layer.** All reads and writes go through `src/core/repo`, which talks to SQLite
  through the `SqlDriver` interface. The core imports nothing from Tauri, React or the DOM.
  The same code already runs on Node (`NodeSqlDriver`, used by the tests), so it can run
  inside a sync server unchanged.
- **Derived tables are rebuildable.** `card_ref` (and later `card_index` and `card_fts`) are
  computed from `card.data` on every save. They are never synced: each device rebuilds them.
- **Media by content hash.** Image files are named by the SHA-256 of their bytes (phase 5), so
  the same file has the same name everywhere and only missing hashes need transferring.

## How sync would work

### Change log

A migration adds a `change_log` table, appended to by the repositories in the same
transaction as each write:

| column | meaning |
|---|---|
| `seq` | local, increasing integer |
| `table_name`, `record_id` | what changed |
| `op` | `upsert` or `delete` |
| `hlc` | hybrid logical clock: wall time + counter + device id, so changes order consistently across devices even with skewed clocks |
| `fields` | for `card`: the field keys that changed; otherwise null |
| `device_id` | the device that made the change |

Each device keeps a `sync_state` row with the last server sequence it pulled and the last local
`seq` it pushed.

### Push and pull

1. **Push.** The device sends its change-log entries after the last pushed `seq`, with the
   current versions of the affected records. The server stores them and assigns each a global
   sequence number.
2. **Pull.** The device asks for everything after its last pulled global sequence and applies
   it in order, inside one transaction, through the same repositories (so `card_ref` and the
   search index are rebuilt as a side effect).

The server is a small Node service that reuses `src/core` with a server-side driver (SQLite
per user, or Postgres behind the same `SqlDriver` interface). Authentication and transport
(HTTPS) are standard and out of scope here.

### Conflicts

- **Plain records** (types, fields, choice items, tags, collections, relations): the
  last writer by `hlc` wins.
- **Cards** merge per field. `card.data` is a document keyed by field key, so two devices
  editing different fields of the same card both keep their edits. When both edit the same
  field, the later `hlc` wins.
- **Rows fields** (armament, armor zones, engagements) merge per row, using each row's
  `_id`: rows added on either side are kept, and a row edited on both sides takes the later
  version.
- **Deletes win over edits made before them** (by `hlc`). An edit made after a delete
  restores the record, the same as Undo does.
- **Choice items** created separately on two devices with the same folded label (for example
  "Henschel" twice) are merged on pull: the later one is soft-deleted and values pointing to
  its key are rewritten to the surviving key.

### Media

On push the device lists the content hashes its cards reference. The server replies with the
ones it lacks, and only those files are uploaded. On pull the device downloads files for hashes
it does not have. Thumbnails are never synced; each device generates its own.

## Phone app

Tauri 2 builds for Android and iOS reuse the same Rust SQLite bridge (`src-tauri/src/db.rs`,
which uses rusqlite with bundled SQLite) and the same TypeScript core. Only the UI layout needs a
phone-sized variant.

## Rules to keep until then

- Never reuse or change an id; never hard-delete outside "Empty trash" and sample-data removal.
- Keep all writes in repositories so the change log can be added in one place.
- Keep field keys and choice item keys immutable (labels can change).
- Keep derived tables derivable: anything that can be recomputed from `card.data` must not be
  the only copy of user data.
- Keep business logic in `src/core`, free of Tauri, React and DOM imports (enforced by ESLint).
