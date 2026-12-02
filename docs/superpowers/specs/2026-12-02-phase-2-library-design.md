# Armory Codex — Phase 2 design: library, search and filters

Date: 2026-12-02
Status: draft, awaiting approval
Builds on: `2026-12-02-armory-codex-design.md` (the main design; its §7.5, §7.8, §9 and §11 apply).

## 1. Intent

Turn the card list into a real library: browse everything as a grid or a table, find any card
by words in its name, notes, history or track record, narrow the library with combinable
filters, and organize cards with tags, manual collections and saved smart filters. Sample data
makes all of this testable from day one.

**Done when:** "German medium tanks in service 1942–1944 with guns ≥ 75 mm, sorted by service
entry" works, on the sample data and on the owner's own cards.

## 2. Goals, non-goals, anti-goals

**Goals**
- Grid and table views; table with selectable columns and sorting by any field, including
  computed ones; empty values always sort last.
- Ctrl+K global search with highlighted matches over names, designations, notes, history and
  track record.
- Filter panel with the brief's filters; AND across filters, OR within one; an "Add condition"
  builder for any other field (so custom fields are covered automatically later).
- Tags (with colours), manual collections, smart collections (saved filter + sort + view).
- ~20 sample tanks and aircraft (plus their guns, engines, conflicts), flagged as samples,
  loadable and deletable from Settings in one action.

**Non-goals (this phase)**
- Relations and the related panel (phase 3), images in the grid (phase 5), metric/imperial
  toggle (phase 6), editing card types or fields (phase 6).
- Bulk editing of field values.

**Anti-goals**
- A library that slows down with thousands of cards (budget: opens < 1 s, filter/search
  < 100 ms at 5,000 cards).
- Filters that silently match the wrong things (e.g. a coaxial MG making every tank "≤ 20 mm").
- Losing the library's state (filters, sort, scroll) when opening a card and coming back.

## 3. Decided by the owner

- Library as described in the conversation playback: library is the home screen; sidebar holds
  Library, collections, smart collections, tags; grid cards show name plate, role, nation,
  service years and three key specs; table with chosen columns; Ctrl+K quick search with
  "Show all in library"; filter panel plus "Add condition"; tags/collections from the card view
  and by multi-select; samples deletable from Settings.
- **Armor filter: pick the zone, default "Hull upper front".**
- Technical approach left to the builder; chosen approach in §4.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **SQLite index tables.** On every card save the repository rewrites the card's rows in `card_index` (one row per searchable value) and `card_fts` (full text). Linked cards' values are copied into the referrer's index (tank gets its gun's caliber). Filters and sorts compile to SQL over the index. | Fast at scale, same on phone/sync server, correlated row conditions are natural. Cost: index maintenance (incl. re-indexing referrers when a gun changes) and a rebuild routine. |
| B | Load all cards into memory and filter in JS. | Simplest, but loads tens of MB at start at 5,000 cards; breaks the < 1 s budget; heavy on phones. |
| C | Query `card.data` JSON directly with `json_extract`. | No index, but full scans for every filter; row-correlated conditions (zone + thickness in the same row) are awkward. |

## 5. Data model (migration 002)

```
card_index (
  card_id   TEXT NOT NULL REFERENCES card(id),
  path      TEXT NOT NULL,   -- see §5.1
  row_key   TEXT,            -- '<rowsFieldKey>:<row _id>' for values inside a row; NULL at top level
  num       REAL,            -- numbers (SI) and computed values
  key       TEXT,            -- choice item key, or target card id for references
  d_start   INTEGER,         -- fuzzy date lower bound yyyymmdd
  d_end     INTEGER          -- fuzzy date upper bound yyyymmdd
)
INDEX (path, num), (path, key), (path, d_start), (card_id)

card_fts  FTS5(card_id UNINDEXED, name, designations, body,
               tokenize = 'unicode61 remove_diacritics 2')

tag              (id, name, name_fold, color, std columns)        UNIQUE name_fold among live rows
card_tag         (id, card_id, tag_id, std columns)               UNIQUE (card_id, tag_id)
collection       (id, name, sort_order, std columns)
collection_card  (id, collection_id, card_id, sort_order, std columns) UNIQUE (collection_id, card_id)
smart_collection (id, name, query JSON, sort_order, std columns)
```
"std columns" = `created_at`, `updated_at`, `deleted_at`, `is_sample` (sync-ready, main design
§6.3). Link rows (`card_tag`, `collection_card`) are soft-deleted like everything else.

### 5.1 Index paths

- Top-level field: `nations`, `service_entry`, `combat_weight`, `power_to_weight` (computed).
- Column inside a rows field: `armor.thickness`, `armor.effective` (computed per row),
  `engagements.outcome`, `main_guns.rounds`. All values from the same row share `row_key`.
- Nested rows: `ammunition.penetration.penetration` with `row_key` of the innermost row.
- Through a reference (one hop): `<ref path>><target field>`, e.g. `main_guns.gun>caliber`,
  `main_guns.gun>gun_type`, `engines.engine>engine_type`, `engagements.conflict>kind`. Only the
  target's number, choice and date fields are copied (not text, not rows). The reference itself is
  indexed as `main_guns.gun` with `key = target id`.
- What is stored per kind: number/computed → `num`; choice → one row per key in `key`;
  reference → one row per target in `key`; date → `d_start`/`d_end` from `fuzzyBounds`;
  text/rich text → not in `card_index` (full text only).
- Built-in "virtual" paths for sorting/filtering metadata are not stored; they map to card columns:
  `$name` (name_fold), `$type`, `$created`, `$updated`.

### 5.2 Full-text content

- `name`: the card name.
- `designations`: alternate names and nickname.
- `body`: plain text of every text and rich-text field (TipTap text, mention labels as current
  card names), text cells inside rows, and the names of linked cards in track record
  (engagements' conflicts) and armament (gun names), so "Kursk" finds every vehicle that fought there.

### 5.3 Maintenance

- `CardRepo.create/rename/setField` rewrite the card's `card_index`, `card_fts` and `card_ref`
  rows in the same transaction (extends Phase 1 behaviour).
- After a card changes, every live card referencing it (via `card_ref`) is re-indexed in the
  same transaction (its copied values may have changed). One hop only, so this terminates.
- Soft delete/restore: index rows stay; queries exclude deleted cards.
- `SearchIndex.rebuildAll()`: idempotent; runs from Settings ("Rebuild search index") and in
  `bootstrap` after built-ins are installed whenever `setting.search_index_version` is behind the
  code's version (so migration 002 only creates tables; a fresh rebuild happens on first launch
  and whenever indexing rules change).

## 6. Query model

A library query is a JSON value, stored verbatim in smart collections:

```ts
type LibraryQuery = { conditions: Condition[]; sort: SortSpec; view?: 'grid' | 'table'; columns?: string[] };
type Condition =                       // all conditions AND together
  | { kind: 'category'; anyOf: ('vehicle' | 'reference')[] }
  | { kind: 'type'; anyOf: string[] }                          // card type keys
  | { kind: 'choice'; paths: string[]; anyOf: string[] }        // OR over keys, any path
  | { kind: 'ref'; paths: string[]; anyOf: string[] }           // OR over target card ids
  | { kind: 'number'; paths: string[]; min?: number; max?: number } // SI, inclusive, any path
  | { kind: 'date'; paths: string[]; from?: number; to?: number }   // yyyymmdd overlap
  | { kind: 'inService'; from: number; to: number; includePrototypes?: boolean } // years
  | { kind: 'row'; rows: string; where: Condition[] }           // all `where` true in the SAME row
  | { kind: 'tag'; anyOf: string[] } | { kind: 'collection'; anyOf: string[] }
  | { kind: 'text'; query: string };                           // full text
type SortSpec = { path: string; dir: 'asc' | 'desc'; agg?: 'min' | 'max' };
```

Semantics (pinned):
- **AND/OR:** conditions AND; values inside one condition OR; several `paths` OR.
- **Row conditions** require every inner condition to match values with the same `row_key`
  (armor zone + thickness, engagement conflict + outcome). Inner paths are relative to the rows
  field (`zone`, `effective`).
- **inService X–Y:** `service_entry.d_start ≤ Y1231` and (`retirement.d_end ≥ X0101`, or
  `service_status = in_service`, or no retirement). Cards with no service entry don't match.
  `service_status = prototype_only` is excluded unless `includePrototypes`. (Main design §11.)
- **Nation** = nation of origin (`nations`); an "Operator" filter uses `operators.nation`.
- **Conflict filters include sub-conflicts:** choosing "Eastern Front" also matches engagements
  whose conflict is "part of" it, at any depth.
- **Text:** each word becomes a quoted prefix term (`"kurs"*`), all words must match; input is
  sanitized so FTS syntax characters can't break the query.
- **Deleted cards** never match; sample cards match like any other.
- **Sorting:** `$name` default; numeric/date paths use `agg` (default `max` for numbers, `min`
  for dates) over multi-valued paths; empty values last in both directions; ties by name.

### 6.1 Named filters in the panel → conditions

| Panel filter | Condition |
|---|---|
| Card type | `type` (default when nothing chosen: `category: vehicle`) |
| Nation | `choice` `['nations']` |
| Operator | `choice` `['operators.nation']` |
| Family / Role / Era | `choice` `['family']` / `['role']` / `['eras']` |
| In service during (year slider) | `inService` |
| Main gun caliber | `number` `['main_guns.gun>caliber', 'guns.gun>caliber']` |
| Gun type | `choice` `['main_guns.gun>gun_type', 'guns.gun>gun_type']` |
| Specific gun | `ref` `['main_guns.gun', 'secondary_weapons.gun', 'guns.gun', 'defensive_guns.gun']` |
| Armor | `row` armor: `zone ∈ {picked zone, default hull_upper_front}` + `number` on `effective` (switch: `thickness`) |
| Top speed | `number` `['speed_road', 'max_speed']` |
| Conflict / Outcome | `row` engagements: `ref conflict ∈ (choice + descendants)` and/or `choice outcome` |
| Tags / Collections | `tag` / `collection` |
| Add condition… | any indexed path of the chosen type(s), with the matching operator for its kind |

Number inputs in filters are in display units (metric) and converted to SI.

## 7. Repository and core API

- `src/core/search/index-builder.ts`: `buildIndexRows(type, card, resolveTarget) → { index: IndexRow[]; fts: FtsRow }`.
- `src/core/search/query.ts`: `compileQuery(q: LibraryQuery) → { sql, params }` (pure, unit tested), FTS term sanitizer.
- `LibraryRepo.search(q, page) → { total, items: LibraryItem[] }` where `LibraryItem` = id, type,
  name, isSample, and the values needed for grid key specs and the requested table columns.
- `LibraryRepo.quickSearch(text, limit) → { id, name, typeKey, snippet }[]` with `snippet()`
  highlighting (`[`…`]` markers turned into `<mark>` by the UI, never raw HTML).
- `TagRepo` (list, create with auto colour, rename, recolour, delete, setCardTags),
  `CollectionRepo` (list, create, rename, delete, add/remove cards, reorder),
  `SmartCollectionRepo` (list, save, update, delete).
- `SampleData`: `load()` (idempotent; skips if samples exist) and `deleteAll()` (hard-deletes
  every `is_sample` card, tag, collection and link row plus their index rows; asks for
  confirmation in the UI with the count). Choice items added by the samples (manufacturers,
  families…) are flagged `is_sample` and deleted only if no remaining card uses them. User cards
  that link to a sample card keep the link, shown as a missing card.

## 8. UI

- **Routes:** `/` library (query state in the URL, so Back restores filters, sort, view and
  scroll), `/collection/:id`, `/smart/:id`, `/tag/:id`, `/card/:id`, `/settings`.
- **Sidebar:** New card; Library; Collections (+ new); Smart collections; Tags; Settings.
- **Toolbar:** search field (Ctrl+K focuses the quick search), Grid | Table, Sort menu,
  "Save as smart collection" (or "Update" when viewing one), result count.
- **Filter panel:** collapsible row of filter chips above results; each chip opens an editor;
  "Add condition"; "Clear all".
- **Grid:** virtualized; card tile with stencil name, type icon, role, nation, service years,
  three key specs (tank: main gun caliber, hull upper front effective armor, combat weight;
  aircraft: max speed, largest gun caliber, service ceiling; gun: caliber; engine: power;
  conflict: start–end). A "Sample" badge on sample cards.
- **Table:** virtualized; checkbox column for multi-select; column picker listing every indexed
  path of the visible types; header click sorts (asc → desc → default).
- **Multi-select actions:** Add to collection, Add tag, Remove from collection (in a collection).
- **Card view additions:** tag chips with add/remove in the header; "Add to collection" menu.
- **Ctrl+K palette:** overlay, 8 best matches with highlighted snippet and type icon; ↑/↓, Enter
  opens; "Show all results in library" applies a `text` condition.
- **Settings:** Load sample data, Delete sample data (shows count, confirms), Rebuild search index.

## 9. Sample data

20 vehicles with core fields filled from well-known figures (best effort; flagged as samples):
- Tanks (12): Panzer IV Ausf. H, Panther Ausf. A, Tiger II, StuG III Ausf. G, T-34 (1941),
  T-34-85, KV-1, IS-2, M4A3E8 Sherman, M26 Pershing, Cromwell, Centurion Mk 3.
- Aircraft (8): Spitfire Mk IX, P-51D Mustang, Fw 190 A-8, Il-2, Yak-3, Ju 87 D, MiG-15, F-86F Sabre.
- Plus their guns, engines and conflicts (WW2 › Eastern Front › Battle of Kursk; Normandy;
  Korean War), linked as in real cards.
- The done-query must return Panzer IV Ausf. H and Panther Ausf. A (and not the StuG III,
  which is an assault gun, nor the Tiger II, a heavy tank).

## 10. Testing

- Unit: index builder (paths, row keys, reference hops, computed values, dates), query compiler
  (each condition kind, AND/OR, row correlation, inService edge cases, conflict descendants,
  sort with empties last, FTS sanitizer), re-indexing referrers when a gun changes, tag/collection
  repos, sample load/delete (nothing left behind, user cards untouched).
- Performance: 5,000 synthetic cards; filter + sort + first page < 100 ms; quick search < 100 ms
  (Node driver).
- UI: filter chips build the expected query; table column picker and sort; Ctrl+K opens and
  highlights; smart collection save/reopen; multi-select add to collection; Settings delete samples.
- E2E: the done-query through the UI on sample data; a filtered search (brief §Testing);
  link two cards and find one by the other's name.

## 11. Builder's calls (owner may override)

- Armor filter compares **effective** thickness by default, with a switch to physical.
- Conflict filter includes sub-conflicts ("part of", any depth).
- Library shows vehicles by default; reference types appear when chosen in the type filter.
- Tag colours are assigned automatically from a fixed palette and can be changed.
- Sample cards show a "Sample" badge; loading samples twice does nothing.
- Deleting samples is a hard delete (main design §6.3 exception for sample data).
- Query state is kept in the URL; smart collections store the whole query including view and columns.
- Table column defaults: Name, Type, Nation, Role, Service entry, Retirement, plus Main gun
  caliber for tanks or Max speed for aircraft.

## 12. Left to the builder

Component structure, virtualization details, exact chip editor layouts, colour palette values,
SQL shape for each condition (as long as semantics in §6 hold and budgets in §2 are met).
