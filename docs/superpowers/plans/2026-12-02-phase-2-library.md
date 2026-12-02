# Phase 2 — Library, Search and Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A library home screen with grid/table views, full-text search, combinable filters, tags, collections, smart collections and removable sample data.

**Architecture:** Every card save rewrites the card's rows in a flat `card_index` table (one row per searchable value, linked cards' values copied in) and an FTS5 table. A pure `compileQuery(LibraryQuery)` turns the JSON query model into parameterized SQL over the index. UI keeps the query in the URL; smart collections store it verbatim.

**Tech Stack:** as Phase 1, plus `@tanstack/react-virtual` 3.14.

**Spec:** `docs/superpowers/specs/2026-12-02-phase-2-library-design.md` (cited as P2§N) on top of `docs/superpowers/specs/2026-12-02-armory-codex-design.md` (main §N).

## Global Constraints

- All Phase 1 constraints (strict TS, core/ui/platform boundaries, std columns, SI storage, commits ending with the Co-Authored-By line, commit to `main`, push at the end of the phase).
- New tables carry `id` (UUIDv7), `created_at`, `updated_at`, `deleted_at`, `is_sample` (P2§5).
- Performance: 5,000 cards → filter + sort + first page < 100 ms; quick search < 100 ms (Node driver) (P2§2).
- Semantics of P2§6 are binding: AND across conditions, OR within; row conditions correlate on `row_key`; inService rule; nation = origin; conflicts include sub-conflicts; empty values sort last both ways; deleted cards never match.
- FTS input is always sanitized (no raw user text in `MATCH`); snippets are rendered as text with `<mark>`, never as HTML.
- UI copy in sentence case, plain verbs; English.

## Review Focus

1. **Odd search input** (`"`, `*`, `-`, `OR`, `NEAR(`, a lone `(`, emoji, empty) — never throws; returns sensible matches or none. Test in Task 3.
2. **Editing a gun after tanks link to it** (change KwK 36 caliber 88 → 75) — "main gun ≥ 80 mm" stops matching the Tiger immediately. Test in Task 2.
3. **Cards with partial data** (no service entry, no retirement, prototype only, no armor rows) — filters neither crash nor mis-match; sorts put them last. Test in Task 3.
4. **Deleting samples when the user's own cards use sample choices or link to sample cards** — user cards untouched; shared choice items survive; links show as missing. Test in Task 5.
5. **Back from a card restores the library exactly** (filters, sort, view, scroll position). Test in Task 7 (state) and Task 13 (E2E).

---

## File Structure

```
src/core/db/migrations/002_library.ts      card_index, card_fts, tag, card_tag, collection, collection_card, smart_collection
src/core/search/index-builder.ts           buildIndexRows()
src/core/search/query-types.ts             LibraryQuery, Condition, SortSpec, LibraryItem
src/core/search/compile.ts                 compileQuery(), ftsMatchExpr()
src/core/search/index-store.ts             writeCardIndex(), reindexReferrers(), rebuildAll(), INDEX_VERSION
src/core/repo/library-repo.ts              LibraryRepo (search, quickSearch, indexedPaths, conflictDescendants)
src/core/repo/tag-repo.ts, collection-repo.ts, smart-repo.ts
src/core/sample/sample-data.ts             SAMPLE_CARDS definitions
src/core/sample/sample-loader.ts           loadSamples(), deleteSamples(), countSamples()
src/ui/library/                            LibraryView, LibraryToolbar, GridView, TableView, ColumnPicker,
                                           FilterBar, filter editors, useLibraryQuery (URL state)
src/ui/search/QuickSearch.tsx              Ctrl+K palette
src/ui/shell/Sidebar.tsx                   reworked navigation
src/ui/card/CardTags.tsx, AddToCollection.tsx
src/ui/settings/SettingsView.tsx
tests/unit/search/*, tests/unit/repo/{tag,collection,smart,library}-repo.test.ts, tests/unit/sample/*,
tests/unit/perf/library-perf.test.ts, tests/unit/ui/{library,filters,quick-search,collections,settings}.test.tsx,
tests/e2e/phase2.spec.ts
```

---

### Task 1: Schema and index builder

**Files:** Create `src/core/db/migrations/002_library.ts` (register in `migrations/index.ts`), `src/core/search/index-builder.ts`, `src/core/search/query-types.ts`. Test `tests/unit/search/index-builder.test.ts`, extend `tests/unit/core/builtin.test.ts` (tables exist).

**Interfaces — Produces:**
```ts
export type IndexRow = { path: string; rowKey: string | null; num: number | null; key: string | null; dStart: number | null; dEnd: number | null };
export type FtsRow = { name: string; designations: string; body: string };
export type TargetInfo = { type: CardType; card: Card };          // a linked card
export function buildIndexRows(type: CardType, card: Card, resolve: (id: string) => TargetInfo | undefined): { index: IndexRow[]; fts: FtsRow };
export function richTextToPlain(doc: unknown, nameOf: (id: string) => string | undefined): string;
```
`query-types.ts` holds the P2§6 types verbatim plus
`LibraryItem = { id; typeKey; name; isSample; values: Record<string, number | string | null> }`.

- [ ] **Step 1: Failing tests** — Tiger with `nations ['de_1933']`, `service_entry {y:1942,m:8}`, `combat_weight 57000`, engines row (700 hp), two armor rows, main gun row → linked gun card (caliber 0.088, gun_type 'rifled'):
  - `nations` row with `key 'de_1933'`; `service_entry` with `dStart 19420801, dEnd 19420831`; `combat_weight num 57000`; `power_to_weight` num ≈ 9.03 (computed indexed).
  - armor rows: `armor.zone key 'hull_upper_front'` and `armor.effective num ≈ 0.10098` share the same `rowKey` `armor:<rowId>`; second row has a different `rowKey`.
  - `main_guns.gun key <gunId>`; `main_guns.gun>caliber num 0.088`; `main_guns.gun>gun_type key 'rifled'`; no text rows in `card_index`.
  - nested: gun card `ammunition.penetration.penetration` rows carry the innermost row's key.
  - fts: `designations` contains alt names + nickname; `body` contains history plain text, mention rendered as the target's current name, and the linked gun's name and engagement conflict names.
  - unresolvable reference → `main_guns.gun` row still present, no `>` rows.
- [ ] **Step 2: Run** `npx vitest run tests/unit/search` — FAIL.
- [ ] **Step 3: Implement.** Migration per P2§5 (FTS tokenizer `unicode61 remove_diacritics 2`; indexes on `(path,num)`, `(path,key)`, `(path,d_start)`, `(card_id)`; unique link constraints; `tag.name_fold`).
- [ ] **Step 4: Run** — PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): search index schema and index builder`.

---

### Task 2: Index maintenance

**Files:** Create `src/core/search/index-store.ts`; modify `src/core/repo/card-repo.ts` (replace `writeRefs` call with `writeCardIndex`), `src/core/bootstrap.ts`. Test `tests/unit/search/index-store.test.ts`.

**Interfaces — Produces:**
```ts
export const INDEX_VERSION = 1;
export function writeCardIndex(tx: SqlDriver, types: CardTypeRepo, cardId: string): Promise<void>;  // card_ref + card_index + card_fts for one card
export function reindexReferrers(tx: SqlDriver, types: CardTypeRepo, cardId: string): Promise<void>; // live cards with card_ref.target = cardId
export function rebuildAll(db: SqlDriver, types: CardTypeRepo): Promise<{ cards: number }>;
```
- `CardTypeRepo` must be able to read inside a transaction: add `CardTypeRepo.get(key, db?: SqlDriver)` using the given driver (cache unchanged). Types are loaded before the transaction opens where possible.
- `bootstrap`: after `installBuiltins`, if `setting.search_index_version` ≠ `INDEX_VERSION` → `rebuildAll` then store the version.

- [ ] **Step 1: Failing tests** — after `setField` the card's `card_index`/`card_fts` reflect the new value; **changing the gun's caliber 0.088 → 0.075 updates the Tiger's `main_guns.gun>caliber` row in the same call** (Review Focus 2); renaming the gun updates the Tiger's FTS body; `rebuildAll` twice gives identical row counts; bootstrap on a DB with old version rebuilds once and records the version; deleted referrers are not re-indexed but keep their rows.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, full suite green.
- [ ] **Step 5: Commit** `feat(core): keep the search index current, including linked cards`.

---

### Task 3: Query compiler and library repository

**Files:** Create `src/core/search/compile.ts`, `src/core/repo/library-repo.ts`; register `library` in `createRepositories`. Tests `tests/unit/search/compile.test.ts`, `tests/unit/repo/library-repo.test.ts`.

**Interfaces — Produces:**
```ts
export function ftsMatchExpr(text: string): string | null;   // '"kurs"* "tig"*' ; null when no usable terms
export function compileQuery(q: LibraryQuery, page: { limit: number; offset: number }, ctx: { conflictIds?: (ids: string[]) => string[] }):
  { sql: string; params: SqlValue[]; countSql: string; countParams: SqlValue[] };
class LibraryRepo {
  search(q: LibraryQuery, page?: { limit: number; offset: number }, valuePaths?: string[]): Promise<{ total: number; items: LibraryItem[] }>;
  quickSearch(text: string, limit?: number): Promise<{ id: string; name: string; typeKey: string; snippet: string }[]>;
  conflictDescendants(ids: string[]): Promise<string[]>;      // ids + all cards whose part_of chain reaches them
  indexedPaths(typeKeys: string[]): Promise<{ path: string; label: string; kind: 'number' | 'choice' | 'ref' | 'date'; unit?: Record<UnitSystem, string>; list?: string }[]>;
}
```
- `values` in `LibraryItem` contains each requested `valuePaths` entry aggregated (max for numbers, min for dates as yyyymmdd, first key for choice) plus virtual `$keyArmor` = effective of the `hull_upper_front` armor row.
- Snippets use FTS5 `snippet(card_fts, -1, '[', ']', '…', 10)`; when the match is only in `name`, the snippet is the name with markers.

- [ ] **Step 1: Failing tests** (built on a small fixture of 8 cards created through repos):
  - each condition kind alone, AND of two, OR within `anyOf`, OR across `paths`.
  - `row` armor: zone hull_upper_front + effective ≥ 0.1 matches Tiger but not a tank whose 100 mm plate is on the turret only.
  - inService: entry 1943/retired 1945 matches 1942–1944; entry 1945 doesn't; no retirement matches; `in_service` status matches; prototype_only excluded unless `includePrototypes`; no service entry never matches (Review Focus 3).
  - conflict "Eastern Front" matches an engagement at "Battle of Kursk" (part_of Eastern Front).
  - deleted cards never returned; reference category default.
  - sort by `service_entry` asc and desc puts cards without entry last both ways; ties by name; sort by `main_guns.gun>caliber` uses max.
  - `ftsMatchExpr` on `'tiger "88'`, `'OR'`, `'NEAR('`, `'-'`, `'*'`, `'🙂'`, `''` never yields invalid FTS (each used in `quickSearch` without throwing) (Review Focus 1); `quickSearch('kursk')` finds a tank whose engagement links Kursk with `[Kursk]` in the snippet.
  - **done query**: German medium tanks, inService 1942–1944, main gun caliber ≥ 0.075, sort service_entry asc → exactly `['Panzer IV Ausf. H', 'Panther Ausf. A']` on a fixture containing those two plus StuG III G (assault gun → excluded by role), Tiger II (heavy → role), T-34 (Soviet → nation), and a fixture-only German medium with a 75 mm gun retired in 1941 (→ excluded by period).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (each condition → `c.id IN (SELECT card_id FROM card_index WHERE …)`; `row` → self-join of `card_index` aliases on `card_id` and `row_key`; tags/collections → link tables with `deleted_at IS NULL`; text → `c.id IN (SELECT card_id FROM card_fts WHERE card_fts MATCH ?)`; sort → correlated scalar subquery with `IS NULL` first key). **Step 4: Run** — PASS, full suite green.
- [ ] **Step 5: Commit** `feat(core): library query compiler, search and quick search`.

---

### Task 4: Tags, collections, smart collections

**Files:** Create `src/core/repo/tag-repo.ts`, `collection-repo.ts`, `smart-repo.ts`; register in `createRepositories`. Tests in `tests/unit/repo/`.

**Interfaces — Produces:**
```ts
type Tag = { id: string; name: string; color: string }; type Collection = { id: string; name: string; count: number };
type SmartCollection = { id: string; name: string; query: LibraryQuery };
class TagRepo { list(): Promise<Tag[]>; create(name: string, color?: string): Promise<Tag>; /* reuses folded-equal name */ rename(id, name); recolor(id, color); remove(id);
  forCard(cardId): Promise<Tag[]>; addToCards(tagId, cardIds: string[]); removeFromCard(tagId, cardId) }
class CollectionRepo { list(): Promise<Collection[]>; create(name); rename(id, name); remove(id); addCards(id, cardIds: string[]); removeCards(id, cardIds: string[]); forCard(cardId): Promise<Collection[]> }
class SmartCollectionRepo { list(); get(id); save(name, query): Promise<SmartCollection>; update(id, patch: { name?: string; query?: LibraryQuery }); remove(id) }
export const TAG_COLORS: string[];  // 8 colours from the app palette, assigned round-robin
```
- [ ] **Step 1: Failing tests** — duplicate tag name ("Kursk" / " kursk") reuses; adding a card twice to a collection keeps one link; removing soft-deletes the link and re-adding revives it; counts exclude deleted cards; smart collection round-trips the query JSON exactly; deleting a tag removes it from `tag` filter results.
- [ ] **Step 2–4:** run FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(core): tags, collections and smart collections`.

---

### Task 5: Sample data

**Files:** Create `src/core/sample/sample-data.ts`, `src/core/sample/sample-loader.ts`. Test `tests/unit/sample/sample.test.ts`.

**Interfaces — Produces:**
```ts
export type SampleCard = { key: string; typeKey: string; name: string; data: Record<string, unknown> /* field values in display-free SI form, refs as sample keys '@gun:kwk40' */ };
export const SAMPLE_CARDS: SampleCard[];  // conflicts and guns/engines first, then vehicles
export function loadSamples(repos: Repositories, db: SqlDriver): Promise<{ created: number }>;   // no-op if any is_sample card exists
export function countSamples(db: SqlDriver): Promise<number>;
export function deleteSamples(db: SqlDriver): Promise<{ deleted: number }>;
```
- Choice values in samples are labels; the loader resolves them with `choices.quickAdd` (marking newly created items `is_sample`) or existing keys.
- Vehicles per P2§9 with: nations, manufacturers, family, role, eras, service_entry, retirement, service_status, number_built, main armament rows linked to gun cards (with caliber and gun type), hull upper front armor row (thickness, angle), engines row (power), combat weight / loaded weight, top speed, crew; aircraft also guns, max speed, ceiling, wing area, weights. Conflicts: World War II › Eastern Front › Battle of Kursk; Operation Overlord; Korean War; with a few engagements on vehicles.

- [ ] **Step 1: Failing tests** — load creates 20 vehicles plus references, all `is_sample`; second load creates 0; the **done query returns exactly Panzer IV Ausf. H and Panther Ausf. A in that order**; delete removes all sample cards, links, index and FTS rows; a user card that uses the sample-created "Henschel" manufacturer keeps it and the item survives; a user card linking to a sample gun still opens and shows a missing link (Review Focus 4); user cards and their index rows are untouched.
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(core): sample data with one-step removal`.

---

### Task 6: Performance check

**Files:** Test `tests/unit/perf/library-perf.test.ts` (tagged so it can be skipped with `PERF=0`).

- [ ] **Step 1:** Generate 5,000 synthetic tanks/aircraft through `CardRepo.create` inside one transaction helper (bypass UI), with random nations, roles, dates, gun links (50 guns) and armor rows.
- [ ] **Step 2:** Assert the done-query style search (4 conditions + sort, first 100) and `quickSearch('tig')` each complete < 100 ms (median of 5 runs). If it fails, add indexes or rewrite SQL (not the budget).
- [ ] **Step 3: Commit** `test(core): library performance budget at 5,000 cards`.

---

### Task 7: Navigation, routes and library URL state

**Files:** Modify `src/ui/App.tsx`, `src/ui/shell/Sidebar.tsx`, `src/ui/queries.ts`; create `src/ui/library/useLibraryQuery.ts`, `src/ui/library/LibraryView.tsx` (skeleton list), `src/ui/settings/SettingsView.tsx` (skeleton). Test `tests/unit/ui/navigation.test.tsx`.

**Interfaces — Produces:**
```ts
export function encodeQuery(q: LibraryQuery): string; export function decodeQuery(s: string | null): LibraryQuery; // URL param `q`
export const DEFAULT_QUERY: LibraryQuery; // { conditions: [], sort: { path: '$name', dir: 'asc' }, view: 'grid' }
export function useLibraryQuery(base?: LibraryQuery): [LibraryQuery, (next: LibraryQuery) => void];
```
- Routes: `/` library, `/collection/:id`, `/smart/:id`, `/tag/:id`, `/card/:id`, `/settings`. Sidebar: New card, Library, Collections (with "New collection"), Smart collections, Tags, Settings; test ids `nav-library`, `nav-collection-<id>`, `nav-smart-<id>`, `nav-tag-<id>`, `nav-settings`, `new-collection`.
- Library scroll position stored per URL in `sessionStorage` and restored on mount (Review Focus 5).
- [ ] **Step 1: Failing tests** — encode/decode round-trip incl. unicode text; library renders at `/`; opening a card then Back restores the URL query; sidebar lists collections/smart collections/tags from repos; Phase 1 tests updated where they relied on the sidebar card list (they now open cards via the library).
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(ui): library home, navigation and URL state`.

---

### Task 8: Grid and table views

**Files:** Create `src/ui/library/GridView.tsx`, `TableView.tsx`, `ColumnPicker.tsx`, `LibraryToolbar.tsx`; add `@tanstack/react-virtual@3.14.31`. Test `tests/unit/ui/library.test.tsx`.

- Grid tile (`grid-card-<id>`): stencil name, type icon, role, nation, service years, three key specs per P2§8, "Sample" badge. Table (`library-table`): header buttons `sort-<path>` cycle asc → desc → default; checkbox `select-<id>`; column picker `column-picker` listing `indexedPaths` for visible types, defaults per P2§11. Toolbar: `view-grid`, `view-table`, `result-count`.
- Virtualization renders only visible rows; jsdom tests set a fixed container height.
- [ ] **Step 1: Failing tests** — grid shows sample-like cards with key specs ("88 mm", "100.98 mm", "57 t"); table sort by Service entry toggles direction and keeps empties last; adding a column from the picker shows its values; selection count shown.
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(ui): library grid and table views`.

---

### Task 9: Filter bar

**Files:** Create `src/ui/library/FilterBar.tsx`, `src/ui/library/filters/*.tsx` (one editor per panel filter, plus `AddCondition.tsx`). Test `tests/unit/ui/filters.test.tsx`.

- Chips (`filter-chip-<id>`) per active condition, "Add filter" menu (`add-filter`) listing P2§6.1 filters; editors: multi-select lists (type, nation, operator, family, role, era, gun type, tags, collections, outcome), card pickers (specific gun, conflict), year range slider with two number inputs (`in-service-from`, `in-service-to`, `include-prototypes`), number range in display units (caliber, top speed), armor editor (zone select default Hull upper front, effective/physical switch, range), Add condition (path picker from `indexedPaths`, editor by kind). "Clear all" (`clear-filters`).
- [ ] **Step 1: Failing tests** — building the done query through the UI produces the expected `LibraryQuery` and shows the two expected results on a seeded fixture; removing a chip removes its condition; armor editor defaults to hull upper front + effective; values typed in mm become SI.
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(ui): filter bar with all panel filters and add condition`.

---

### Task 10: Quick search (Ctrl+K)

**Files:** Create `src/ui/search/QuickSearch.tsx`; mount in shell. Test `tests/unit/ui/quick-search.test.tsx`.

- Ctrl+K (and the toolbar search field) opens `quick-search`; results `quick-result-<id>` with type icon and snippet where `[`/`]` markers become `<mark>` elements (text nodes only); ↑/↓/Enter; Escape closes; "Show all results in library" (`quick-show-all`) navigates to `/` with a `text` condition.
- [ ] **Step 1: Failing tests** — Ctrl+K opens and focuses; typing "kursk" lists the tank with `<mark>Kursk</mark>`; Enter opens the card; snippet containing `<img>` text renders literally; show-all applies the filter.
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(ui): Ctrl+K quick search with highlighted matches`.

---

### Task 11: Tags, collections and smart collections in the UI

**Files:** Create `src/ui/card/CardTags.tsx`, `src/ui/card/AddToCollection.tsx`, `src/ui/library/SelectionBar.tsx`, `src/ui/library/SaveSmartDialog.tsx`; modify `CardView.tsx`, `LibraryView.tsx`, `Sidebar.tsx`. Test `tests/unit/ui/collections.test.tsx`.

- Card header: tag chips (`card-tags`, add via type-ahead with create), "Add to collection" menu (`add-to-collection`). Library selection bar (`selection-bar`): Add to collection, Add tag, Remove from collection (collection view). Collection/tag/smart views reuse `LibraryView` with a base condition. Toolbar "Save as smart collection" (`save-smart`) / "Update smart collection" (`update-smart`); sidebar rename/delete via context buttons.
- [ ] **Step 1: Failing tests** — tag a card from its header and see it in `/tag/:id`; multi-select two cards → add to "Kursk" collection → collection shows 2; save a filtered library as smart collection, reopen it from the sidebar with the same filters and view; update it after changing a filter.
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(ui): tags, collections and smart collections`.

---

### Task 12: Settings

**Files:** Complete `src/ui/settings/SettingsView.tsx`. Test `tests/unit/ui/settings.test.tsx`.

- Buttons `load-samples` (disabled with a note when samples exist), `delete-samples` (confirm dialog stating the number of sample cards and that it cannot be undone; `confirm-delete-samples`), `rebuild-index` (shows card count when done).
- [ ] **Step 1: Failing tests** — load shows 20 vehicles in the library; delete asks, then removes them and leaves a user card; rebuild reports the count.
- [ ] **Step 2–4:** FAIL → implement → PASS, full suite green.
- [ ] **Step 5: Commit** `feat(ui): settings for sample data and index rebuild`.

---

### Task 13: End-to-end

**Files:** Create `tests/e2e/phase2.spec.ts`; adjust `tests/e2e/ui.ts` (`open()` now goes through the library) and Phase 1 specs as needed.

- [ ] **Step 1: Specs** — (a) load samples from Settings, build the done query with the filter bar, switch to table sorted by Service entry: rows are exactly Panzer IV Ausf. H, Panther Ausf. A; open Panther, press Back: same filters, view and rows (Review Focus 5). (b) Ctrl+K "kursk" shows highlighted results; Enter opens one. (c) Link a new tank to a sample gun, then find the tank by searching the gun's name. (d) Phase 1 specs still pass.
- [ ] **Step 2: Run** `npm run test:e2e` — fix harness/test ids only; all pass.
- [ ] **Step 3: Commit** `test(e2e): Phase 2 library, search and filters`.

---

### Task 14: Changelog, docs, verification, push

- [ ] **Step 1:** `CHANGELOG.md` `## [0.2.0] - Phase 2: Library, search and filters` (user-visible features); README: mention sample data and the index rebuild.
- [ ] **Step 2: Verify** — typecheck, lint, `npx vitest run`, `cargo test`, `npm run test:e2e` all pass.
- [ ] **Step 3: Commit** `docs: changelog and README for Phase 2`; tag `v0.2.0-phase2`; `git push origin main --tags`.
