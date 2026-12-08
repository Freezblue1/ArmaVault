# Phase 6 Round B — Custom types, fields and choice lists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner create and edit card types, sections, fields and choice lists from Settings, and make every part of the app treat an owner-made type like a built-in one.

**Architecture:** Two new editing surfaces over the existing type-system tables: `TypeEditRepo` (types, sections, fields) and editing methods on `ChoiceRepo` (items, lists, merge). A pure `rewriteChoiceValues` walks card data by type definition for merges. Copied sections carry `copied_from` so the comparison lines them up with their originals. UI lives under `/settings/types` and `/settings/lists`.

**Tech Stack:** Tauri 2, React 19, TypeScript strict, SQLite (`node:sqlite` in tests), TanStack Query, React Router, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-phase-6b-custom-types-design.md`

## Global Constraints

- Field, section, type and list **keys are immutable**; labels editable. New keys are unique against **soft-deleted rows too** (every unique index covers deleted rows).
- Owner-made field keys: `c_` + `slug(label)` (`slug` from `src/core/text.ts`), suffixed `_2`, `_3`… until unique across every field (live or deleted) of every type using the section.
- Copied fields keep the original key; copied sections get key `<typeKey>_<originalKey>` and `copied_from = <root original key>` (a copy of a copy points at the root).
- Deleting a field/section never touches `card.data`; index and `card_ref` rows stay; readers use live fields only.
- `installBuiltins` contract unchanged: inserts missing built-ins, rewrites built-in fields' kind/config/help, never touches owner-made rows or owner edits of labels/hidden/order/type name/plural/icon/category/section attachment.
- Built-in types, sections, lists and fields cannot be deleted; built-in fields allow only label, hidden and order changes; built-in tables' columns are read-only.
- Kind and quantity ("Measures") are fixed after a field is created.
- Owner-made tables: one level of columns (no Table column inside a Table).
- Every change calls `repos.cardTypes.invalidate()` and invalidates TanStack keys `['types']`, `qk.cards` (`['cards']`) and `['organize']` (smart collections) as relevant.
- Commits go to `main`, messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- UI copy is plain English; every control has a `data-testid` as named in its task.

## Review Focus

1. A field added to a shared section (Origin) whose label matches a field on another type using that section is refused with a message naming that type — Task 3 test `refuses a label already used on another type of the section`.
2. A copy of a copy (Gunship from Helicopter from Aircraft) still lines up with Aircraft in the comparison (`copied_from` is the root) — Task 2 test `a copy of a copy points at the root section` and Task 5 test `lines up a copy of a copy with the original`.
3. Merging when a card's multi choice already holds both items leaves one value, not two — Task 4 test `merge collapses a multi value that held both`.
4. A smart collection filtering on a field that is then deleted matches nothing, and matches again after restore — Task 5 test `a condition on a deleted field matches nothing until restored`.
5. A second `installBuiltins` run after owner edits (renamed built-in type, hidden built-in field, merged built-in item, owner section on Tank) keeps all of them — Task 1 test `installer keeps owner edits`.

---

### Task 1: Storage for copies and tile figures

**Files:**
- Create: `src/core/db/migrations/007_custom_types.ts`
- Modify: `src/core/db/migrations/index.ts`, `src/core/domain/types.ts`, `src/core/repo/card-type-repo.ts`
- Test: `tests/unit/repo/type-edit-repo.test.ts` (new file; later tasks add to it)

**Interfaces:**
- Produces:
  - Migration 007: `ALTER TABLE field_group ADD COLUMN copied_from TEXT`; `ALTER TABLE card_type ADD COLUMN tile_fields TEXT`.
  - `FieldGroup` gains `copiedFrom: string | null; isBuiltin: boolean`.
  - `CardTypeSummary` gains `tileFields: string[] | null`.
  - `CardTypeRepo.get` / `list` fill them.

- [ ] **Step 1: Write the failing tests** in `tests/unit/repo/type-edit-repo.test.ts`:
  - `it('reads copied_from and tile_fields')`: `UPDATE field_group SET copied_from='aircraft_performance' WHERE key='tank_mobility'`, `UPDATE card_type SET tile_fields='["crew"]' WHERE key='tank'`, `invalidate()` → `get('tank')` has the Mobility group `copiedFrom === 'aircraft_performance'`, `isBuiltin === true`, `tileFields` `['crew']`; `aircraft` has `tileFields === null`.
  - `it('installer keeps owner edits')`: rename type `tank` to "Panzer" (SQL), hide field `crew` (`hidden=1`), soft-delete built-in choice item `ammo_types/he`, insert an owner group `x_notes` attached to `tank` at sort 99; run `installBuiltins(db, ids, clock)` again → name "Panzer", `crew` hidden, `he` still deleted, `x_notes` still attached.
- [ ] **Step 2: Run** `npx vitest run tests/unit/repo/type-edit-repo.test.ts` — Expected: FAIL (`copiedFrom` undefined).
- [ ] **Step 3: Implement** the migration, register it, extend types and the two SELECTs (`g.copied_from`, `g.is_builtin AS group_builtin`, `t.tile_fields` parsed as JSON array or null).
- [ ] **Step 4: Run** the test, `npx vitest run`, `npm run typecheck`, `npm run lint` — Expected: PASS (installer test passes without installer changes; if it fails, fix the installer, not the test).
- [ ] **Step 5: Commit** `feat(core): storage for copied sections and tile figures`.

---

### Task 2: Types and sections

**Files:**
- Create: `src/core/repo/type-edit-repo.ts`
- Modify: `src/core/repo/index.ts` (add `typeEdit: TypeEditRepo` to `Repositories`)
- Test: `tests/unit/repo/type-edit-repo.test.ts`

**Interfaces:**
- Consumes: Task 1 fields.
- Produces (`class TypeEditRepo(db, ids, clock, cardTypes: CardTypeRepo)`; every method invalidates `cardTypes`):
  - `COMMON_SECTIONS = ['identity','origin','service','history','track_record','assessment'] as const`
  - `createType(input: { name: string; namePlural: string; icon: string; category: CardCategory; startFrom?: string }): Promise<CardTypeSummary>`
  - `updateType(key: string, patch: { name?: string; namePlural?: string; icon?: string; category?: CardCategory; tileFields?: string[] | null }): Promise<void>`
  - `deleteType(key: string): Promise<void>`
  - `cardCount(typeKey: string): Promise<number>` (live + soft-deleted cards)
  - `addSection(typeKey: string, label: string): Promise<FieldGroup>`
  - `renameSection(groupKey: string, label: string): Promise<void>`
  - `moveSection(typeKey: string, groupKey: string, toIndex: number): Promise<void>`
  - `detachSection(typeKey: string, groupKey: string): Promise<void>` / `attachSection(typeKey: string, groupKey: string): Promise<void>`
  - `deleteSection(typeKey: string, groupKey: string): Promise<void>` / `restoreSection(typeKey: string, groupKey: string): Promise<void>` / `deletedSections(typeKey: string): Promise<{ key: string; label: string }[]>`
  - `typesUsingSection(groupKey: string): Promise<CardTypeSummary[]>`

- [ ] **Step 1: Write the failing tests:**
  - `it('creates a blank type with the common sections and a roles list')`: `createType({ name:'Ship', namePlural:'Ships', icon:'ship', category:'vehicle' })` → key `'ship'`; `get('ship').groups.map(g=>g.key)` equals `COMMON_SECTIONS`; `repos.choices.allowsQuickAdd('roles_ship')` → `true`; `cardTypes.list()` contains it with `isBuiltin:false`.
  - `it('copies a type’s own sections and shares the common ones')`: `createType({ name:'Helicopter', …, startFrom:'aircraft' })` → groups: the six common keys (shared ids equal Aircraft's), then `helicopter_aircraft_offense`, `helicopter_aircraft_defense`, `helicopter_aircraft_performance`, `helicopter_aircraft_crew_dims_weights` with `copiedFrom` = the original key, labels equal, field keys and configs equal Aircraft's, every copied field `isBuiltin:false`.
  - `it('a copy of a copy points at the root section')`: Gunship from Helicopter → `gunship_helicopter_aircraft_performance` (or any unique key) has `copiedFrom === 'aircraft_performance'`.
  - `it('makes keys unique and refuses duplicate names')`: `createType({ name:'Tank', … })` rejects `'A type called "Tank" already exists'`; create "Ship", soft-delete it via `deleteType`, create "Ship" again → key `'ship_2'`.
  - `it('refuses to delete built-in types and types with cards')`: `deleteType('tank')` rejects `'Built-in types can’t be deleted'`; Ship with one card rejects `'Ship still has 1 card. Move or delete it first.'` (plural: `'still has 12 cards. Move or delete them first.'`); empty Ship deletes, its own sections and `roles_ship` soft-deleted, common sections untouched.
  - `it('adds, renames, moves and deletes an owner section, keeping values')`: on Ship `addSection('ship','Armament')` → key `ship_armament`, last; `moveSection` to 0 reorders; `renameSection` on `origin` changes Tank's Origin label too; after Task 3 exists this test also adds a field — here only: `deleteSection('ship','ship_armament')` hides it from `get`, `deletedSections` lists it, `restoreSection` brings it back; `deleteSection('tank','origin')` rejects `'Built-in sections can’t be deleted'`.
  - `it('detaches and re-attaches common sections on custom types only')`: Ship `detachSection('ship','track_record')` removes it; `attachSection` brings the same link row back (no unique-constraint error); `detachSection('tank','origin')` rejects `'Built-in types keep their built-in sections'`.
  - `it('lists the types using a section')`: `typesUsingSection('origin')` names include Tank, Aircraft, Gun, Engine.
- [ ] **Step 2: Run** `npx vitest run tests/unit/repo/type-edit-repo.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Copying runs in one transaction: for each non-common group of the source type, insert a `field_group` (`is_builtin=0`, `copied_from = source.copied_from ?? source.key`) and copy its live `field_def` rows (`is_builtin=0`, same key/kind/config/help/sort/hidden); attach in source order after the common sections. `roles_<key>` list: `choice_list` insert with `allow_quick_add=1, is_builtin=0`. Type names compared with `foldText`.
- [ ] **Step 4: Run** the test file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): create, copy and delete card types and sections`.

---

### Task 3: Fields

**Files:**
- Modify: `src/core/repo/type-edit-repo.ts`, `src/core/repo/library-repo.ts` (live paths)
- Test: `tests/unit/repo/type-edit-repo.test.ts`

**Interfaces:**
- Produces:
  - `type NewField = { label: string; kind: Exclude<FieldKind, 'computed'>; config: FieldConfig; help?: string }`
  - `type FieldPatch = { label?: string; help?: string; hidden?: boolean; config?: Partial<NumberConfig & TextConfig & ChoiceConfig & ReferenceConfig & RowsConfig> }` (no `kind`; `config.quantity` ignored/refused)
  - `addField(groupKey: string, field: NewField): Promise<FieldDef>`
  - `updateField(fieldId: string, patch: FieldPatch): Promise<void>`
  - `moveField(fieldId: string, toIndex: number): Promise<void>`
  - `deleteField(fieldId: string): Promise<void>` / `restoreField(fieldId: string): Promise<void>` / `deletedFields(groupKey: string): Promise<FieldDef[]>`
  - `fieldUsage(fieldKey: string, typeKeys: string[]): Promise<number>` — live cards of those types with `data[fieldKey]` present
  - `defaultUnits(q: Quantity): Record<UnitSystem, string>` and `defaultPrecision(q: Quantity): number` exported from `src/core/units/prefs.ts` (values from parent design §7.3; length m/ft, mass kg/lb, power hp_metric/hp_mech, force kN/lbf, speed km_h/mph, climb_rate m_s/ft_min, velocity m_s/ft_s, pressure kg_cm2/psi, area m2/ft2, volume l/gal_us, angle deg/deg, rate_of_fire rpm/rpm, count ''/''; use the unit keys `units.ts` already defines and add any missing)

- [ ] **Step 1: Write the failing tests:**
  - `it('adds a number field with a c_ key, default units and order')`: `addField('ship_armament', { label:'Main battery calibre', kind:'number', config:{ quantity:'length', unit:{metric:'mm',imperial:'in'} } })` → key `'c_main_battery_calibre'`, last in group, `isBuiltin:false`; adding the same label again rejects `'Another field on Ship is already called "Main battery calibre"'`.
  - `it('refuses a label already used on another type of the section')`: `addField('origin', { label:'crew', kind:'number', config:{quantity:'count',unit:{metric:'',imperial:''}} })` rejects `'Another field on Tank is already called "Crew"'` (Tank's Crew lives in another section; the first clashing type in type sort order is named).
  - `it('keeps keys unique against deleted fields')`: add `Rotor diameter`, `deleteField`, add `Rotor diameter` again → key `'c_rotor_diameter_2'`.
  - `it('updates labels and settings but not kind or measures')`: `updateField` label/help/precision/better applies; built-in `crew` accepts `{ label:'Crew size', hidden:true }` and rejects `{ help:'x' }` and `{ config:{ precision:1 } }` with `'Built-in fields keep their settings'`; owner field rejects `{ config:{ quantity:'mass' } }` with `'What a field measures can’t change'`.
  - `it('refuses tables inside owner tables')`: `addField(…, { kind:'rows', config:{ columns:[{ key:'x', label:'X', kind:'rows', config:{columns:[]} }] } })` rejects `'A table can’t contain another table'`; column keys inside owner tables are made `c_`+slug and unique within the table.
  - `it('deletes and restores a field keeping its values')`: Ship card with `c_main_battery_calibre` value; `fieldUsage('c_main_battery_calibre',['ship'])` → 1; `deleteField` → `get('ship')` lacks it, `deletedFields('ship_armament')` lists it, card data still has the value; `restoreField` → back, same position.
  - `it('refuses to delete built-in fields')`: rejects `'Built-in fields can’t be deleted; hide them instead'`.
  - `it('moves fields within a section')`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Label clash check: every live field of every type that uses the group (via `card_type_group`), compared with `foldText`. Key uniqueness: all `field_def.key` (live or deleted) in all groups of those types. `defaultUnits`/`defaultPrecision` in prefs.ts.
- [ ] **Step 4: Run** the file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): add, edit, hide, delete and restore fields`.

---

### Task 4: Choice list editing and merge

**Files:**
- Create: `src/core/repo/choice-rewrite.ts`
- Modify: `src/core/repo/choice-repo.ts`, `src/core/repo/index.ts` (ChoiceRepo gets `cardTypes` and `smart` access as needed)
- Test: `tests/unit/repo/choice-edit.test.ts`

**Interfaces:**
- Produces:
  - `rewriteChoiceValues(type: CardType, data: CardData, listKey: string, from: string, to: string | null, listOf: (def: ColumnDef) => string): { data: CardData; changed: boolean }` — walks top-level fields and table rows (any depth), single and multi; `to=null` clears; multi values deduplicate.
  - `rewriteQueryChoice(query: LibraryQuery, listPaths: Set<string>, from: string, to: string | null): { query: LibraryQuery; changed: boolean }` — recurses into `row.where`; drops a `choice` condition left with no keys.
  - `type ChoiceListSummary = { key: string; name: string; isBuiltin: boolean; itemCount: number; allowQuickAdd: boolean; usedBy: string[] }` (`usedBy` like `"Tank › Manufacturers"`)
  - `ChoiceRepo`: `lists(): Promise<ChoiceListSummary[]>`, `createList(name: string): Promise<string>`, `deleteList(key: string): Promise<void>`, `setQuickAdd(key: string, on: boolean)`, `addItem(listKey: string, label: string): Promise<ChoiceItem>`, `renameItem(itemId: string, label: string)`, `moveItem(itemId: string, toIndex: number)`, `setColor(itemId: string, color: string | null)`, `usage(listKey: string): Promise<Record<string, number>>`, `removalImpact(itemId: string): Promise<{ cards: number; smartCollections: number }>`, `merge(fromItemId: string, intoItemId: string): Promise<{ cards: number; smartCollections: number }>`, `removeItem(itemId: string): Promise<{ cards: number; smartCollections: number }>`, `aliases(itemId: string): Promise<string[]>`, `removeAlias(itemId: string, alias: string)`.
  - `ChoiceItem` gains `aliases: string[]` (from `meta.aliases`, default `[]`).

- [ ] **Step 1: Write the failing tests** in `tests/unit/repo/choice-edit.test.ts`:
  - `rewriteChoiceValues`: single top-level (`manufacturers` multi on tank `['henschel_sohn']` → `['henschel']`), in-table (`ammunition[].ammo_type` on a gun), roles list via `listByType` (`roles_tank`), `to=null` clears single (key removed) and multi (item removed, empty array → key removed), unrelated lists untouched.
  - `it('merge collapses a multi value that held both')`: `['henschel','henschel_sohn']` → `['henschel']`.
  - `it('merges items across cards, saved filters and aliases')`: two tank cards use "Henschel & Sohn" (quick-added), one uses "Henschel"; a smart collection with `{kind:'choice', paths:['manufacturers'], anyOf:['henschel_sohn']}`; `merge` returns `{ cards: 2, smartCollections: 1 }`; cards now hold `henschel`; library query on `henschel` returns 3; smart query now `anyOf:['henschel']`; `items('manufacturers')` lacks Henschel & Sohn; `quickAdd('manufacturers','Henschel & Sohn')` returns the Henschel item; `aliases(henschel.id)` → `['Henschel & Sohn']`.
  - `it('removes an item in use, clearing it')`: `removalImpact` → `{cards:1, smartCollections:0}`; `removeItem` → card value gone, item gone, re-added label gets a new key `'x_2'` style (unique against deleted).
  - `it('usage counts live cards, tables included')`: `usage('ammo_types')` counts a gun whose ammunition row uses `apcbc`; soft-deleted card not counted.
  - `it('edits items and lists')`: add/rename/move/setColor; `createList('Hull types')` → key `'hull_types'` with quick-add on; `deleteList` refuses built-in (`'Built-in lists can’t be deleted'`) and lists a field uses (`'This list is used by Ship › Hull type'`); `lists()` shows `usedBy` and `roles_tank` named "Roles — Tank".
  - `it('the installer does not bring back a merged built-in item')`: merge `ammo_types/he` into `heat`, run `installBuiltins` → `he` still absent.
- [ ] **Step 2: Run** `npx vitest run tests/unit/repo/choice-edit.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Paths that use a list: from every live type, every choice field/column whose `listKeyFor(def, typeKey)` is the list, as index paths (`field` or `rows.col`, nested `a.b.c`) — reuse the path naming `writeCardIndex` uses. Candidate cards: `SELECT DISTINCT card_id FROM card_index WHERE key = ? AND path IN (…)`. Merge/remove in one transaction: rewrite + `UPDATE card SET data, updated_at` + `writeCardIndex` per card, rewrite smart collections, soft-delete the item, append alias to the kept item's `meta`. `quickAdd` also matches `meta.aliases` (fold compare) of live items.
- [ ] **Step 4: Run** the file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): edit choice lists, merge and remove items`.

---

### Task 5: New types across library, comparison and tiles (core)

**Files:**
- Create: `src/core/library/tiles.ts`
- Modify: `src/core/compare/build.ts`, `src/core/repo/library-repo.ts`, `src/ui/library/LibraryView.tsx` (`visibleTypes`), `src/ui/library/GridView.tsx`
- Test: `tests/unit/core/compare.test.ts`, `tests/unit/repo/library-custom-types.test.ts` (new), `tests/unit/ui/library.test.tsx` or a new `tests/unit/ui/custom-types-library.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `DEFAULT_TILE_FIELDS: Record<string, string[]>` (tank `['main_guns.gun>caliber','$keyArmor','combat_weight']`, aircraft `['max_speed','guns.gun>caliber','ceiling']`, gun `['caliber']`, engine `['power','thrust_dry']`, conflict `['$dates']`) and `tilePaths(type: CardTypeSummary): string[]` (`type.tileFields ?? DEFAULT_TILE_FIELDS[type.key] ?? []`).
  - `visibleTypes(conditions, types: CardTypeSummary[]): string[]` — default = keys of `category === 'vehicle'`.
  - `LibraryRepo` drops conditions (and sort paths) whose path is not a live indexed path of any live type, treating such a condition as matching nothing.
  - `buildComparison` treats groups with the same `copiedFrom ?? key` as one section (label of the first; fields = union by key in first-seen order).

- [ ] **Step 1: Write the failing tests:**
  - compare: `it('lines up a copied section with its original')` — Helicopter from Aircraft (via `TypeEditRepo` on a test DB), a heli card and an aircraft card both with `max_speed` → one row `max_speed` in one section, both cells filled, winner marked; `it('lines up a copy of a copy with the original')`.
  - library repo: `it('a condition on a deleted field matches nothing until restored')` — Ship card with `c_hull_number` = 5 (number); query `{kind:'number', paths:['c_hull_number'], min:1}` returns it; `deleteField` → returns none; `restoreField` → returns it.
  - UI: `it('shows a new vehicle type in the library by default with its tile figures')` — create Ship (vehicle) with a number field and `tileFields:['c_displacement']`, one card with a value → library home shows the card and its tile shows the label and formatted value; a Reference type's card is not shown by default.
- [ ] **Step 2: Run** those files — Expected: FAIL.
- [ ] **Step 3: Implement.** `GridView` reads tile figures through `tilePaths` and the type's field/IndexedPath labels and units (existing `$keyArmor` and conflict dates kept as special paths); `LibraryView` requests those paths in `fillValues`. `visibleTypes` callers pass `useCardTypes().data`.
- [ ] **Step 4: Run** the files, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat: owner-made types in the library, tiles and comparison`.

---

### Task 6: Settings → Card types (list, new type, type header, icons)

**Files:**
- Create: `src/ui/settings/types/TypesPage.tsx`, `src/ui/settings/types/NewTypeDialog.tsx`, `src/ui/settings/types/TypeEditorPage.tsx` (header + delete; panels come in Task 7)
- Modify: `src/ui/App.tsx` (routes `settings/types`, `settings/types/:key`), `src/ui/settings/SettingsView.tsx` (links "Card types", "Choice lists"), `src/ui/icons.tsx` (new icons), `src/ui/queries.ts` (`useTypeEdit` mutations helper `invalidateTypes(client)`), `src/ui/styles.css`
- Test: `tests/unit/ui/type-editor.test.tsx`

**Interfaces:**
- Consumes: Task 2 `TypeEditRepo`.
- Produces:
  - `TYPE_ICONS: readonly string[]` = `['tank','plane','gun','engine','conflict','ship','helicopter','artillery','wheeled','missile','person','document','box']`, each drawn in `icons.tsx` in the existing 20×20 line style.
  - `invalidateTypes(client: QueryClient): Promise<void>` — invalidates `['types']`, `['cards']`, `['library']` (whatever keys `useCardTypes`/library use).
  - Test ids: `settings-types-link`, `settings-lists-link`, `types-row-<key>`, `new-type`, `new-type-name`, `new-type-plural`, `new-type-icon-<icon>`, `new-type-category-vehicle|reference`, `new-type-start` (select: "Blank" + types), `new-type-submit`, `type-name`, `type-plural`, `type-icon`, `type-category-vehicle|reference`, `delete-type`, `confirm-delete-type`, `type-delete-error`.

- [ ] **Step 1: Write the failing tests:**
  - `it('lists types and creates one from Aircraft')`: `/settings` → click `settings-types-link` → rows for the five built-ins with "Built-in"; `new-type` → name "Helicopter" (plural prefilled "Helicopters"), icon `helicopter`, start from Aircraft, submit → navigates to `/settings/types/helicopter`; `repos.cardTypes.get('helicopter')` has 10 groups.
  - `it('edits the type header')`: change name/plural/icon/category → stored; the sidebar/new-card dialog shows the new name.
  - `it('deletes an empty custom type and refuses one with cards')`: `delete-type` + confirm on Ship with a card shows `type-delete-error` "Ship still has 1 card. Move or delete it first."; without cards → back to the list, row gone; built-in types show no `delete-type`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/type-editor.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): card types list, new type and type header`.

---

### Task 7: Type editor — sections and field list

**Files:**
- Create: `src/ui/settings/types/SectionList.tsx`, `src/ui/settings/types/FieldList.tsx`
- Modify: `src/ui/settings/types/TypeEditorPage.tsx`, `src/ui/styles.css`
- Test: `tests/unit/ui/type-editor.test.tsx`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces test ids: `section-<key>` (button selecting it; text includes "shared" for sections other types use), `section-shared-note` (panel heading "Origin — also on Tank, Aircraft, Gun, Engine"), `add-section`, `add-section-input`, `rename-section-<key>`, `rename-section-input`, `section-up-<key>` / `section-down-<key>` (plus Alt+ArrowUp/Down on the focused section), `detach-section-<key>`, `attach-section` (select of detached common sections), `delete-section-<key>`, `confirm-delete-section`, `deleted-sections`, `restore-section-<key>`, `field-row-<key>`, `field-up-<key>` / `field-down-<key>` (plus Alt+arrows), `toggle-field-hidden-<key>`, `delete-field-<key>`, `delete-field-impact` (text "12 cards have a Hover ceiling. The values are kept and come back if you restore the field."), `confirm-delete-field`, `deleted-fields`, `restore-field-<key>`.

- [ ] **Step 1: Write the failing tests:**
  - `it('shows shared sections and who else uses them')`: Helicopter editor → `section-origin` contains "shared"; selecting it shows `section-shared-note` "Origin — also on Tank, Aircraft, Gun, Engine".
  - `it('adds, renames, reorders, deletes and restores a section')`.
  - `it('detaches and re-attaches a common section on a custom type')`; built-in type shows no `detach-section-*` for built-in sections.
  - `it('hides, reorders, deletes and restores fields with the value count')`: card with a value → delete shows `delete-field-impact` with "1 card has a …" singular wording; after confirm the field row is gone and `deleted-fields` lists it; restore brings it back.
  - `it('keeps built-in fields from being deleted')`: Tank's `crew` row has hide but no delete.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Reorder with up/down buttons and Alt+arrow keys (no drag library; same keyboard model as the gallery).
- [ ] **Step 4: Run** the file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): type editor sections and field list`.

---

### Task 8: Field form, tile figures, preview and card link

**Files:**
- Create: `src/ui/settings/types/FieldForm.tsx`, `src/ui/settings/types/TileFigures.tsx`, `src/ui/settings/types/TypePreview.tsx`
- Modify: `src/ui/settings/types/TypeEditorPage.tsx`, `src/ui/card/CardView.tsx` (link), `src/ui/styles.css`
- Test: `tests/unit/ui/field-form.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 4 (`createList`), 5 (`tilePaths`, `IndexedPath`).
- Produces test ids: `add-field`, `field-form`, `field-label`, `field-kind` (select: Text, Long text, Number, Range, Date, Choice, Link to card, Table — new fields only; shown as text for existing), `field-multi`, `field-quantity` (select of quantities, new fields only), `field-unit-metric`, `field-unit-imperial`, `field-precision`, `field-better` (Higher/Lower/Neither), `field-list` (select of lists + "New list…"), `field-targets-<typeKey>` (checkboxes), `field-quick-create`, `field-columns` (nested editor: `add-column`, `column-<i>-label`, `column-<i>-kind`, `remove-column-<i>`), `field-help`, `field-save`, `field-error`, `edit-field-<key>`, `tile-figure-0|1|2` (selects; "—" = none), `type-tab-fields`, `type-tab-preview`, `type-preview`, `card-edit-type` (card page button "Edit <Type> fields…").

- [ ] **Step 1: Write the failing tests:**
  - `it('adds a number field that measures length with preset units')`: kind Number, quantity Length → units prefill m / ft; change metric to mm; Better = Higher; save → stored config `{quantity:'length', unit:{metric:'mm',imperial:'ft'}, better:'higher', precision:<default>}`; a card of that type shows the field and accepts "12" as 0.012 m.
  - `it('adds a choice field with a new list')`: "New list…" → list named after the field created with quick-add; field config `list` = that key.
  - `it('adds a link field to chosen types')` and `it('adds a table with columns')` (Text + Number columns; Table not offered as a column kind).
  - `it('edits a built-in field’s label only')`: Tank `crew` form shows label editable, kind/measure/precision read-only, no save of other settings.
  - `it('shows the refusal for a clashing label')`: `field-error` text from the repo.
  - `it('picks tile figures')`: `tile-figure-0` = the new number field → `cardTypes.get(key).tileFields` `['c_…']`; "—" on all three → `[]`.
  - `it('previews the card layout')`: `type-tab-preview` → `type-preview` lists section headings and field labels in order, hidden fields left out.
  - `it('opens the editor from a card')`: Tank card → `card-edit-type` reads "Edit Tank fields…" and navigates to `/settings/types/tank`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/field-form.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** Preview renders section headings and labels with each field's kind summary (no live editors). Tile figure options: the type's `indexedPaths` of kind number, date or choice, plus special defaults.
- [ ] **Step 4: Run** the file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): field form, tile figures, preview and card link`.

---

### Task 9: Settings → Choice lists

**Files:**
- Create: `src/ui/settings/lists/ListsPage.tsx`, `src/ui/settings/lists/ListEditorPage.tsx`, `src/ui/settings/lists/MergeDialog.tsx`
- Modify: `src/ui/App.tsx` (routes `settings/lists`, `settings/lists/:key`), `src/ui/styles.css`
- Test: `tests/unit/ui/choice-lists.test.tsx`

**Interfaces:**
- Consumes: Task 4.
- Produces test ids: `lists-row-<key>`, `new-list`, `new-list-name`, `delete-list`, `list-quick-add`, `add-item`, `add-item-input`, `item-row-<key>` (contains the usage text "42 cards" / "1 card" / "Not used"), `rename-item-<key>`, `rename-item-input`, `item-up-<key>` / `item-down-<key>` (plus Alt+arrows), `item-color-<key>` (palette select), `merge-item-<key>`, `merge-target` (select), `merge-impact` (text "3 cards will change from Henschel & Sohn to Henschel. This can't be undone." plus " 1 smart collection will be updated." when > 0), `confirm-merge`, `delete-item-<key>`, `delete-impact`, `delete-merge-instead`, `confirm-remove-item`, `item-aliases-<key>`, `remove-alias-<key>-<i>`.

- [ ] **Step 1: Write the failing tests:**
  - `it('lists the choice lists with who uses them')`: rows for `manufacturers` ("Tank › Manufacturers" etc.) and "Roles — Tank".
  - `it('adds, renames, reorders and colours items')`.
  - `it('merges an item with the count and keeps the label as an alias')`: three cards as in Task 4 → merge dialog shows `merge-impact` exact text; confirm → row gone, Henschel shows "3 cards" and alias "Henschel & Sohn".
  - `it('deleting an unused item is a plain delete; an item in use offers merge first')`: `delete-impact` "Used by 1 card." with `delete-merge-instead` and `confirm-remove-item` ("Remove from 1 card").
  - `it('creates a list and deletes an unused owner list')`; built-in lists show no `delete-list`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/choice-lists.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** The usage count is a link to the library filtered on that item (`{kind:'choice', paths:<the list's top-level paths>, anyOf:[key]}`, all types) when the list has a top-level path; plain text otherwise (spec §8.1).
- [ ] **Step 4: Run** the file, full suite, typecheck, lint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): choice list editor with merge`.

---

### Task 10: E2E acceptance

**Files:**
- Create: `tests/e2e/phase6b.spec.ts`

**Interfaces:**
- Consumes: everything above; `launchApp`, `ui(page)` from `tests/e2e/`.

- [ ] **Step 1: Write** `test('a Helicopter type from Aircraft, a custom field, tiles, comparison and a merge survive a restart')`, `test.setTimeout(300_000)`:
  1. Settings → `load-samples`, wait for "Added 20 sample vehicles".
  2. `settings-types-link` → `new-type`: "Helicopter", icon helicopter, Vehicle, start from Aircraft → editor.
  3. Select the copied Performance section → `add-field`: "Rotor diameter", Number, Length (units m/ft) → save; set `tile-figure-0` to Rotor diameter, `tile-figure-1` to Max speed.
  4. New card dialog → type Helicopter, name "Mi-24"; set Rotor diameter 17.3 and Max speed 335.
  5. Library home (default filter) shows "Mi-24" with "17.3 m" and "335 km/h" on its tile.
  6. Compare Mi-24 with "Fw 190 A-8" (address `/compare?cards=…` via table selection): one "Max speed" row with both values and Fw 190 marked best.
  7. Settings → `settings-lists-link` → `lists-row-manufacturers` → add "Mil Moscow"; open Mi-24 and set Manufacturers to it; back in the list merge "Mil Moscow" into a new item "Mil" (add "Mil" first) → `merge-impact` says 1 card.
  8. `app.restart()`; Mi-24 card shows Manufacturers "Mil", Rotor diameter "17.3 m"; `/settings/types/helicopter` still lists Rotor diameter.
- [ ] **Step 2: Run** `npm run test:e2e` in the background (about 8 min) — Expected: all specs pass (14 tests).
- [ ] **Step 3: Commit** `test(e2e): Phase 6 Round B custom types and choice lists`.
