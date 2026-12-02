# Armory Codex — Design

Date: 2026-12-02
Status: draft, awaiting approval

## 1. Intent

A personal desktop knowledge base for everything the owner knows about tanks and
military aircraft. Every vehicle is a card holding structured data plus free
notes. Cards link to each other and can be explored as a lineage tree, a free
graph, or a timeline, and searched and filtered across everything.

It is a single-user tool for an enthusiast who wants depth (penetration tables,
armor zones, track records) without being forced to fill everything in. Cards
can be half-finished forever.

It must be ready for a phone build and a sync server later, without building
either now.

## 2. Goals, non-goals, anti-goals

**Goals**
- Card types and their fields are data. New types (ships, artillery,
  helicopters) and custom fields can be added from the app without code changes.
- Rich structured data: typed fields, units stored in SI, nested row lists,
  computed values.
- Shared reference records: guns, engines and conflicts are cards of their own
  that vehicles point to.
- Typed two-way relations; lineage tree, free graph, timeline, comparison views.
- Fast full-text search and combinable filters; smart collections.
- Media with annotation and source citation.
- Works fully offline; network is used only for the optional Wikipedia/Wikidata
  import.

**Non-goals (for now)**
- Sync, accounts, multi-user editing, cloud storage.
- A phone UI. Only the architecture is kept ready for it.
- User-written formulas for computed fields (computed fields use a fixed set of
  built-in calculators that any type can use).

**Anti-goals (would be a failure even if it works)**
- Losing data: a crash, a bad migration or a mistaken delete must never wipe
  user data. Deletes are soft; the database is snapshotted automatically.
- Forcing completeness: no required fields other than the name.
- Hard-coding Tank/Aircraft in UI or logic such that a new type needs code.
- SQL or Tauri calls in UI components.
- A slow library once there are thousands of cards and images.

## 3. Constraints

- Tauri 2 desktop app (Windows first), React + TypeScript (strict).
- SQLite with FTS5. Media files in `media/` next to the database, named by
  content hash; the DB stores references only.
- React Flow for graph and lineage views; custom timeline component; TipTap for
  rich text.
- Vitest for unit tests, Playwright for end-to-end tests.
- Every record: UUID, `created_at`, `updated_at`, soft-delete marker.
- All data access through a repository layer. Business logic in plain
  TypeScript with no Tauri dependency.
- Six phases. After each: tests pass, `CHANGELOG.md` updated, work committed.

Toolchain present on the dev machine: Node 26 (built-in `node:sqlite`, SQLite
3.54, FTS5 confirmed), Rust 1.100 (MSVC), VS 2022 Build Tools, WebView2.

## 4. Approaches considered

### 4.1 Where data logic lives

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **TypeScript core + thin Rust SQL bridge.** Domain model, field system, units, calculators, filters, relations and repositories live in `src/core/`, plain TS. They talk to SQLite through a `SqlDriver` interface. In the app the driver calls ~150 lines of Rust (rusqlite, bundled SQLite with FTS5) holding one connection. In tests the driver wraps Node's built-in `node:sqlite`. | Logic is portable to Tauri mobile (same Rust bridge) and to a Node sync server (same core). Unit tests run in Vitest against real SQLite. Cost: every query crosses the IPC boundary (fine at this scale). |
| B | Rust core: domain + repositories in Rust, UI calls typed commands. | Faster, but business rules and their tests live in Rust; types duplicated in TS; harder to run in a Node sync server. |
| C | SQLite in the webview (wa-sqlite / sql.js) persisted to a file. | Rejected: weak for large DBs, awkward file and media access, no gain. |

Why not `tauri-plugin-sql`: it uses a connection pool, so multi-statement
transactions are not reliable across calls, and FTS5 availability depends on its
build. A custom bridge with a single serialized connection is smaller and
predictable.

### 4.2 How card values are stored

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **One JSON document per card + derived index tables.** `card.data` holds all field values keyed by field key. On every save the repository rewrites the card's rows in `card_index` (filter/sort values), `card_ref` (references) and `card_fts` (full text). | Nested rows (gun → ammo → penetration) are natural; a card loads in one query; types-as-data is easy. Cost: index must be kept in sync (done in one transaction by the repository; a "rebuild index" routine exists). |
| B | EAV: one DB row per value. | Rejected: nested rows become painful; dozens of joins per card. |
| C | A table per card type. | Rejected: contradicts "types are data". |

### 4.3 Views libraries

- **Graph and lineage: React Flow (xyflow) + elkjs** for automatic layered
  layout. React-native custom nodes (card thumbnails, flags), panning/zooming,
  handles low thousands of nodes. Cytoscape/Sigma scale further but integrate
  worse with React; expected data size does not need them.
- **Timeline: custom React component** (SVG with virtualized rows). vis-timeline
  is not React, is dated in styling, and fuzzy-date rendering (approximate ends,
  prototype-only spans) plus war bands are easier to own.

## 5. Decided by the owner

- Guns, engines and conflicts are **shared records**, not text per card.
- Those shared records are **full cards** (types Gun, Engine, Conflict), with
  history, media, sources and notes. They appear in graph and search. The
  library shows vehicle types by default and reference types via a filter.
- Conflicts feed the timeline war bands ("major wars I can edit" = Conflict
  cards of kind War).
- Nations, manufacturers and designers are simple choice lists, not cards.
- Armor angles are measured **from vertical** by default; each armor row can be
  switched to "from horizontal". Effective thickness = thickness / cos(angle
  from vertical).
- Everything in the original spec (pasted brief) not contradicted here.

## 6. Architecture

```
ArmaVault/
  src/
    core/            plain TS, no Tauri, no React, no DOM
      domain/        types: CardType, FieldDef, FieldValue, FuzzyDate, Relation...
      fields/        field kinds, value normalization, validation
      units/         quantities, SI conversion, display presets
      calc/          calculator registry (effective armor, P/W, wing loading, T/W)
      db/            SqlDriver interface, migrations, schema
      repo/          repositories (CardRepo, CardTypeRepo, ChoiceListRepo, ...)
      search/        index builder, FTS, filter → SQL compiler (phase 2)
      builtin/       built-in type, field and choice-list definitions
    platform/        adapters implementing core interfaces
      tauri/         TauriSqlDriver, media store, file dialogs
      node/          NodeSqlDriver (tests, seed script, future sync server)
    ui/              React app; talks only to repositories via a context
  src-tauri/         Rust: SQL bridge, media/thumbnail commands, app paths
  tests/
    unit/            Vitest
    e2e/             Playwright
  scripts/seed.ts    sample data (phase 2)
  docs/              sync-plan.md, specs, plans
```

Boundaries enforced by ESLint `no-restricted-imports`: `src/core` may not import
`@tauri-apps/*`, `react`, `src/ui` or `src/platform`; `src/ui` may not import
`src/platform/*/` internals or contain SQL (it gets repositories via context).

### 6.1 SQL bridge (Rust)

Commands: `db_open(path)`, `db_query(sql, params) → rows`, `db_execute(sql,
params) → {changes, lastInsertRowid}`, `db_begin`, `db_commit`, `db_rollback`,
`db_backup(destPath)`. One `rusqlite::Connection` behind a mutex, opened with
WAL, `foreign_keys=ON`. The TS `SqlDriver` serializes transactions with an
async mutex so only one is open at a time. `rusqlite` with feature `bundled`
(FTS5 and JSON enabled); a startup self-check verifies FTS5.

### 6.2 Storage location

Library folder = Tauri app data dir (`%APPDATA%\<app id>\library\`) containing
`armory.db`, `media/`, `snapshots/`. Tests and E2E override the folder with an
environment variable. Moving the library folder is a phase 6 setting.

Automatic snapshot: on launch, if the newest snapshot is older than 24 h, copy
the DB via SQLite backup API into `snapshots/armory-YYYY-MM-DD.db`; keep 7.

### 6.3 IDs, timestamps, deletes

- IDs: UUIDv7 strings (time-ordered, good index locality, sync-friendly).
- `created_at`, `updated_at`: ISO-8601 UTC with milliseconds, set by the
  repository, never by UI.
- Soft delete: `deleted_at` (NULL = live). All repository reads exclude deleted
  rows unless asked. "Purge" (hard delete) only from Trash (phase 6) and for
  sample data.
- `is_sample` flag on cards, choice items, relations and media created by the
  seed script, so "Delete sample data" removes them in one action.

### 6.4 Migrations

Numbered TS migration modules in `src/core/db/migrations/`, applied in order
inside a transaction; version kept in `PRAGMA user_version`. A snapshot is taken
before any migration runs. Built-in type definitions are installed and upgraded
by migrations using stable keys; user changes to built-in fields (label, hidden,
order) are preserved across upgrades.

## 7. Data model

### 7.1 Type system tables

```
card_type        id, key, name, name_plural, icon, category ('vehicle'|'reference'),
                 is_builtin, sort_order, created_at, updated_at, deleted_at
field_group      id, key, label, sort_order, is_builtin, ...      -- a card section
card_type_group  card_type_id, field_group_id, sort_order          -- groups shared by types
field_def        id, field_group_id, key, label, kind, config JSON, help,
                 sort_order, is_builtin, hidden, ...
choice_list      id, key, name, allow_quick_add, is_builtin, ...
choice_item      id, choice_list_id, key, label, sort_order, color, meta JSON,
                 is_sample, ...
```

Field groups are the "common core": Tank and Aircraft both attach the Identity,
Origin, Service, History, Track record and Assessment groups; Gun attaches
Identity, Origin, History, Assessment plus Ballistics; a future Ship type can
reuse any group. Editing a shared group changes every type that uses it.

Field `key` is immutable once created (labels are editable), so stored data
never needs rewriting when a field is renamed.

### 7.2 Field kinds

| kind | stored value (`v`) | config |
|---|---|---|
| `text` | string, or string[] when `multi` | `multi`, `placeholder` |
| `rich_text` | TipTap JSON document | — |
| `number` | number in SI | `quantity`, `displayUnit` per system, `precision`, `min` |
| `range` | `{min?, max?}` in SI | same as number |
| `date` | FuzzyDate | — |
| `choice` | item **key**, or key[] when `multi` (keys are immutable slugs, unique per list; labels can change) | `list` (key) or `listByType: 'roles'`, `multi` |
| `reference` | card id, or id[] when `multi` | `targetTypes` (keys), `multi`, `quickCreate` |
| `rows` | `Row[]` | `columns`: nested field definitions (any kind, incl. `rows`) |
| `computed` | not stored; computed on read and indexed | `calculator`, `inputs` (field paths) |

Every stored value is wrapped so metadata can attach to any field or row cell:

```ts
type FieldValue<T> = {
  v: T;
  approx?: true;                 // "about", "~"
  cites?: Citation[];            // phase 5: {sourceId, page?, timestamp?, note?}
  imported?: { from: 'wikidata' | 'wikipedia'; ref: string; at: string }; // phase 6
};
type Row = { _id: string } & Record<string, FieldValue<unknown>>;
card.data: Record<fieldKey, FieldValue<unknown>>
```

FuzzyDate: `{ y: number; m?: 1-12; d?: 1-31; approx?: true }`. Sort key
`y*10000 + (m??0)*100 + (d??0)`; range checks treat a missing month/day as the
whole year/month.

Empty = key absent. Unknown keys (from a deleted custom field) are preserved,
not dropped.

### 7.3 Units

Stored SI except angles (degrees) and the conventional derived quantities noted.
Each quantity has a metric and an imperial display unit; fields may override
(armor and caliber in mm/in, dimensions in m/ft, range in km/mi).

| quantity | stored | metric display | imperial display |
|---|---|---|---|
| length | m | mm / m / km (per field) | in / ft / mi |
| mass | kg | kg / t | lb / short ton |
| power | W | hp (metric, PS) — kW selectable | hp (mechanical) |
| force (thrust) | N | kN (kgf selectable) | lbf |
| speed | m/s | km/h | mph (knots selectable) |
| climb rate | m/s | m/s | ft/min |
| pressure | Pa | kg/cm² (kPa selectable) | psi |
| area | m² | m² | ft² |
| volume | m³ | L | US gal |
| angle | deg | ° | ° |
| power-to-weight | W/kg | hp/t | hp/short ton |
| wing loading | kg/m² | kg/m² | lb/ft² |
| rate of fire | rounds/min | rpm | rpm |
| count | — | — | — |

Phase 1 displays metric; the conversion engine supports both. The global
metric/imperial toggle and per-quantity preferences ship in phase 6.

### 7.4 Calculators

Fixed registry in `src/core/calc`, referenced by key from `computed` field
configs, so custom types can reuse them:

- `effectiveArmor(thickness, angle, angleRef)` → `t / cos(θ_vertical)`; null
  when inputs are missing or θ ≥ 90°. `angleRef='horizontal'` uses θ = 90° − angle.
- `powerToWeight(totalPower, mass)` → W/kg. Total power = Σ(engine row power ×
  count).
- `wingLoading(loadedMass, wingArea)` → kg/m².
- `thrustToWeight(totalThrust, loadedMass)` → thrust / (mass × 9.80665). Uses
  afterburning thrust when present, else dry. Null for aircraft without thrust
  figures (propeller aircraft show power-to-weight instead).
- `sumRows(rows, column, countColumn?)` helper.

Computed values are written to `card_index` on save so they can be filtered and
sorted.

### 7.5 Cards and indexes

```
card        id, card_type_id, name, data JSON, cover_media_id, is_sample,
            created_at, updated_at, deleted_at
card_ref    card_id, field_path, target_card_id     -- every reference value, incl. inside rows
card_index  card_id, path, num, text, item_id, date_key  -- flattened values for filter/sort (phase 2)
card_fts    FTS5(card_id UNINDEXED, name, designations, body)  -- phase 2
```

`card_ref` exists from phase 1: it powers "Mounted on: Tiger I, Tiger (P)…" on
a gun card, "shares gun with" suggestions, and re-indexing referrers when a gun
card changes (so "gun caliber ≥ 75 mm" stays correct). Paths through references
are indexed on the vehicle, e.g. `armament.main_guns.gun→caliber`.

The name is a column (required, default "Untitled <type>"); everything else is
in `data`.

### 7.6 Built-in types and fields

Shared groups (vehicles):

- **Identity**: name, alternate names/designations (text multi), nickname.
- **Origin**: nations (choice multi, `nations`), manufacturers (choice multi,
  quick add), designers (choice multi, quick add), family (choice, `families`,
  quick add), role (choice, per-type list), era/generation tags (choice multi,
  `eras`).
- **Service**: design start, first prototype, service entry, retirement
  (dates); service status (choice: In service, Retired, Prototype only,
  Unknown); number built (number, count); operators (rows: nation, from, to,
  notes).
- **History**: history (rich text).
- **Track record**: engagements (rows: conflict → Conflict card, date from,
  date to, place, outcome (choice: Victory, Defeat, Draw, Mixed, Inconclusive),
  notes); assessment (rich text).
- **Assessment**: strengths (text multi), weaknesses (text multi), my rating
  (number 0–10, step 0.5), personal notes (rich text).
- Sources: phase 5 (separate tables, see §9).

**Tank**
- *Offensive armament*: main guns (rows: gun → Gun card, mount (turret / hull /
  casemate / sponson), rounds stowed); secondary weapons (rows: gun → Gun card,
  count, mount, rounds); total ammo stowage (count); fire control (text);
  stabilization (choice: None, Vertical, Two-plane).
- *Defensive*: armor zones (rows: zone (choice: hull upper front, hull lower
  front, hull side, hull rear, turret front, mantlet, turret side, turret rear,
  roof, floor, superstructure front/side), thickness (mm), angle (°), angle
  reference (vertical/horizontal), effective thickness (computed), RHAe vs KE,
  RHAe vs CE, notes); armor types (choice multi: RHA, cast, face-hardened,
  spaced, composite, ERA, NERA, slat…); active protection (text); smoke (text);
  NBC protection (choice: None, Collective, Overpressure, Unknown).
- *Mobility*: engines (rows: engine → Engine card, count, power each); combat
  weight; power-to-weight (computed); top speed road; top speed off-road; range
  road; range off-road; suspension (choice, quick add); ground pressure;
  transmission (text).
- *Crew & dimensions*: crew (count); length hull; length with gun; width;
  height.

**Aircraft**
- *Offensive armament*: guns (rows: gun → Gun card, count, location, rounds per
  gun); ordnance (rows: category (Bomb, Rocket, Missile, Torpedo, Pod, Drop
  tank), name, mass each, count, notes); max payload; hardpoints (count).
- *Defensive*: defensive guns (rows: gun → Gun card, count, position, rounds);
  armor (text) and armor mass; self-sealing tanks (choice: Yes, Partial, No);
  countermeasures (choice multi: chaff, flares, towed decoy, …); ECM (text);
  stealth features (text).
- *Performance*: engines (rows: engine → Engine card, count, power each, thrust
  dry each, thrust afterburner each); max speed; altitude of max speed; service
  ceiling; range; ferry range; combat radius; climb rate; wing loading
  (computed); thrust-to-weight (computed); power-to-weight (computed).
- *Crew, dimensions, weights*: crew; length; wingspan; height; wing area;
  empty weight; loaded weight; max takeoff weight.

**Gun** (reference): Identity, Origin, Service, History, Assessment, plus
*Ballistics*: caliber (mm), barrel length (calibers), barrel length (m), gun type
(choice: rifled, smoothbore, howitzer, autocannon, machine gun, recoilless,
launcher), rate of fire, ammunition (rows: name, ammo type (choice: AP, APC,
APBC, APCBC, APCR/HVAP, APDS, APFSDS, HE, HEAT, HESH, smoke, other), projectile
mass, muzzle velocity, penetration (rows: distance, plate angle, penetration,
notes), notes).

**Engine** (reference): Identity, Origin, Service, History, Assessment, plus
*Specifications*: engine type (choice: petrol, diesel, multifuel, gas turbine,
inline piston, radial piston, turbojet, turbofan, turboprop, rocket),
configuration (text, e.g. V12), displacement, power, thrust dry, thrust
afterburner, dry weight, cooling (choice: liquid, air).

**Conflict** (reference): Identity, History, Assessment, plus *Conflict*: kind
(choice: War, Theater/Campaign, Battle, Operation), part of (→ Conflict),
start, end (dates), place/theater (text), belligerents (rows: side label,
nations), outcome summary (text), show as timeline band (choice Yes/No, default
Yes for kind War).

Choice lists shipped empty-but-quick-add: manufacturers, designers, families,
suspension. Shipped populated: nations (current and historical states, ISO-style
code + name), roles per type, eras/generations, and the enumerations above.

### 7.7 Relations (phase 3)

```
relation_type  id, key, label, inverse_label, symmetric, category
               ('lineage'|'rival'|'shared'|'together'|'custom'), is_builtin, ...
relation       id, relation_type_id, from_card_id, to_card_id, note, is_sample, ...
```

One row per relation; the reverse is read from the other side using
`inverse_label` (or the same label when symmetric). Built-ins: successor of /
predecessor of, variant of / has variant, derived from / basis for, prototype
of / prototype, faced in combat (symmetric), designed to counter / countered by,
shares chassis with (symmetric), escorted / escorted by, combined arms with
(symmetric). "Same gun" and "same engine" are not stored: they are derived from
`card_ref` and shown in the related panel and graph. Relations work between any
cards, including guns, engines and conflicts.

### 7.8 Organization (phase 2)

`tag`, `card_tag`, `collection`, `collection_card` (manual, ordered),
`smart_collection` (saved filter JSON + sort). All with standard id/timestamp/
soft-delete columns.

### 7.9 Media and sources (phase 5)

`media` (id, sha256, ext, mime, width, height, bytes), `card_media` (card,
media, caption, credit, source_id, date, license, license_url, sort, is_cover),
`annotation` (card_media id, vector JSON), `source` (kind: book, website, video,
document; title, author, publisher, year, url, notes), citations inside
`FieldValue.cites` and as a TipTap citation mark in rich text. Files at
`media/ab/abcdef….ext`, thumbnails at `media/thumbs/<hash>_<size>.webp`
generated in Rust on import. Core defines a `MediaStore` interface; the Tauri
adapter implements it.

## 8. UI

React 19 + Vite, React Router, TanStack Query over repository calls, Tailwind
CSS with Radix primitives, design tokens (CSS variables) from day one so the
phase 6 theme toggle is cheap. UI language: English.

Phase 1 screens:

```
┌──────────┬────────────────────────────────────────┬──────────────┐
│ Codex    │ Tiger I  "Tiger"            Tank · 🇩🇪  │ Linked cards │
│          │ [ gallery strip — phase 5 placeholder ] │ Main gun     │
│ Search…  │ ▾ Identity                              │  8.8cm KwK36 │
│ + New    │ ▾ Origin                                │ Engine       │
│          │ ▾ Service                               │  Maybach HL230│
│ All cards│ ▾ Offensive armament                    │ Conflicts    │
│  Tiger I │   Main guns  [table, rows expand]       │  Kursk       │
│  Bf 109  │ ▸ Defensive                             │              │
│  …       │ ▸ Mobility                              │              │
└──────────┴────────────────────────────────────────┴──────────────┘
```

- Card list (simple, phase 1) with name search; full library in phase 2.
- New card: pick a type, enter a name, land in the card view.
- Card view: collapsible sections (state remembered per type), edit-in-place
  per field (click to edit, Enter/blur saves, Esc reverts), autosave per field.
  Empty fields are shown dimmed in edit mode and hidden in a "hide empty"
  reading mode.
- Editors per kind: text/multi-text chips, number with unit and "~" toggle,
  range, fuzzy date (year / month / day + approx), choice with type-ahead and
  quick add, reference with type-ahead and "Create Gun card '…'" (creates a stub
  and links it), rows as an inline table with an expandable row for nested
  rows, rich text (TipTap: headings, lists, tables, links, `@` card mentions),
  computed values read-only with formula tooltip.
- Linked cards panel (phase 1): outgoing references grouped by field, and
  backlinks ("Mounted on", "Fought at Kursk"). Becomes the related panel with
  relations in phase 3.
- Delete card: soft delete with an Undo toast.

## 9. Testing

- **Unit (Vitest)**: calculators, unit conversion and display, FuzzyDate
  ordering and overlap, value normalization, migrations on an empty and an
  upgraded DB, repositories (soft delete, timestamps, card_ref maintenance)
  against `node:sqlite`; later filters, FTS and relation symmetry.
- **E2E (Playwright)**: drives the real Tauri app by connecting to WebView2
  over the Chrome DevTools Protocol (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=
  --remote-debugging-port`, `chromium.connectOverCDP`), with the library folder
  pointed at a temp directory. Phase 1: create a card, fill fields, restart the
  app, verify it reopens. Later: link two cards, filtered search.
- **Phase 1 acceptance**: an E2E scenario builds a full Tiger I (with 8.8 cm
  KwK 36 and Maybach HL230 cards) and a full Bf 109 G-6 (with MG 131, MG 151/20,
  DB 605 cards), restarts, and checks every section survives.
- **Seed script** (phase 2): ~20 tanks and aircraft plus their guns, engines and
  conflicts, all `is_sample`, with "Delete sample data" in settings.

## 10. Phases

1. **Foundations**: scaffold (Tauri + React + strict TS, ESLint boundaries,
   Vitest, Playwright/CDP harness), Rust SQL bridge + Node driver, migrations,
   type-system schema, built-in types/groups/fields/choice lists (Tank,
   Aircraft, Gun, Engine, Conflict), units, calculators, repositories,
   card list, new card, card view with all field editors, linked-cards panel,
   soft delete, automatic snapshots, `docs/sync-plan.md`. Done when: Tiger I
   and Bf 109 created in full and reopened after restart.
2. **Library, search, filters**: grid/table views, selectable columns, sort by
   any field, `card_index` + FTS5, Ctrl+K search with highlights, filter panel,
   tags, collections, smart collections, seed script. Done when: "German medium
   tanks in service 1942–1944 with guns ≥ 75 mm, sorted by service entry" works.
3. **Relations and lineage tree**.
4. **Graph and timeline**.
5. **Media, annotation, sources and citations**.
6. **Comparison, Wikipedia/Wikidata import, custom types and fields from the
   UI, metric/imperial toggle, themes, export/backup archive, Windows
   packaging.**

Each phase gets its own implementation plan in `docs/superpowers/plans/`.

## 11. Builder's calls (made in this document; owner may override)

- "Nation" filter means nation of origin; a separate "Operator" filter matches
  operators rows. (Phase 2's acceptance query uses nation of origin.)
- "In service during X–Y": service entry ≤ Y and (retirement ≥ X, or status In
  service, or retirement unknown). Unknown-end cards are included and marked
  open-ended. Prototype-only cards are excluded unless the filter includes
  prototypes; on the timeline they are drawn from first prototype, hatched.
- Rating scale 0–10 in half steps.
- Custom fields and custom types editor ships in phase 6 with custom types;
  the data model supports them from phase 1. Inline quick-add of choice items
  works from phase 1.
- Penetration rows carry plate angle alongside distance.
- Composite armor rows carry optional RHAe vs KE / CE alongside physical
  thickness.
- Deleted cards still referenced elsewhere display as "Name (deleted)".
- Expected scale for performance budgets: up to ~5,000 cards and ~50,000
  images; library opens in under 1 s, search returns in under 100 ms.
- Library location defaults to the app data folder; relocating it is phase 6.

## 12. Left to the builder

Component structure, styling details, exact choice-list contents beyond what
is listed, IPC error handling, TanStack Query cache keys, how the rows editor
lays out deeply nested rows, and E2E harness mechanics.
