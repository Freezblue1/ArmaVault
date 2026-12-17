# Tank Template in Twelve Sections — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The built-in Tank card shows the owner's twelve sections, with typed fields for comparable facts and a guided notes box per section, and existing libraries upgrade without losing anything.

**Architecture:** Tank stops using the six shared sections and the four old tank sections and gets twelve tank-only sections whose fields reuse today's keys (values live in `card.data` by key, so nothing is rewritten). A one-time upgrade step after `installBuiltins` relinks Tank in existing libraries. Supporting changes: new units, rich-text guide text (Tiptap `Placeholder`), comparisons that line fields up by key, the type editor's shared-section offer, and empty sections starting collapsed.

**Tech Stack:** TypeScript, React 19, TanStack Query, Tiptap 3.35.1, SQLite (`node:sqlite` in tests), Vitest (core + ui projects), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-tank-template-design.md`

## Global Constraints

- Commit straight to `main` (owner's standing choice); push only to `https://github.com/Freezblue1/ArmaVault.git`.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Field keys listed in spec §5 without *new* keep exactly today's key. New keys are exactly as written in spec §5 (including `practical_rof`, not `rate_of_fire`). `fuel` and `ammo_load` are not built (spec §5 "One home per fact").
- Section keys: `tank_s01_identity`, `tank_s02_specs`, `tank_s03_mobility`, `tank_s04_armor`, `tank_s05_firepower`, `tank_s06_crew`, `tank_s07_combat`, `tank_s08_variants`, `tank_s09_operators`, `tank_s10_upgrades`, `tank_s11_assessment`, `tank_s12_legacy`. Section labels are the owner's: "Identity and history", "Basic specs", "Mobility", "Armor", "Firepower", "Crew and ergonomics", "Combat record", "Variants and derivatives", "Operators and exports", "Modernizations and conversions", "Comparison and assessment", "Legacy and preservation".
- Each section's notes field is rich text labelled "<Section label> notes" (e.g. "Mobility notes"); labels are unique across the Tank type.
- Aircraft, Gun, Engine and Conflict definitions don't change.
- `@tiptap/extensions` is added as a direct dependency pinned to exactly `3.35.1`.
- Units (spec §6): `N_m` "N·m" / `lb_ft` "lb·ft" (torque); `L_100km` "L/100 km" / `gal_us_100mi` "US gal/100 mi" (fuel_consumption); `pct` "%" (percent); `s` "s" and `h` "h" (time).
- Plain-English UI copy, curly apostrophes in user-facing strings as elsewhere in the app.

## Review Focus

1. An owner renamed a moved built-in field to a label one of the new fields also uses (e.g. renamed "Crew" to "Crew positions"): the upgrade still completes and both fields show. (Test in Task 4.)
2. A library restored from an old backup after this version shipped (marker absent, old structure): the next start upgrades it the same way. A library already in the new shape but without the marker (fresh install): the step changes nothing and sets the marker. (Tests in Task 4.)
3. A hidden field with a value on old Tank stays hidden after the upgrade, and its value stays on the card. (Test in Task 4.)
4. Comparing a Tank with a custom type copied from the old Tank (its sections have `copiedFrom` = `tank_offense` …): same-key fields line up in one row. (Test in Task 6.)
5. Wikipedia import into a Tank still offers crew, combat weight, lengths, speeds, ranges, engines and main guns (keys unchanged), and never offers `practical_rof`. (Test in Task 3.)

---

### Task 1: New units

**Files:**
- Modify: `src/core/domain/types.ts` (Quantity gains `torque`, `fuel_consumption`, `percent`, `time`)
- Modify: `src/core/units/units.ts` (UNITS and the metric→imperial map)
- Modify: `src/core/units/prefs.ts` (`DEFAULT_UNITS`)
- Modify: any other exhaustive `Record<Quantity, …>` or quantity name list the compiler or the type editor's "measures" picker needs (e.g. `src/ui/settings/types/FieldForm.tsx` names)
- Test: `tests/unit/core/units.test.ts`

**Interfaces:**
- Produces: unit keys `N_m`, `lb_ft`, `L_100km`, `gal_us_100mi`, `pct`, `s`, `h`; quantities `torque`, `fuel_consumption`, `percent`, `time`.

- [ ] **Step 1: Write the failing test** `converts torque, fuel consumption, percent and time`:
  `toSI(1, 'N_m') === 1`; `fromSI(toSI(100, 'lb_ft'), 'N_m')` ≈ 135.58 (2 dp); `fromSI(toSI(50, 'L_100km'), 'gal_us_100mi')` ≈ 21.26 (2 dp); `imperialOf('N_m') === 'lb_ft'`, `imperialOf('L_100km') === 'gal_us_100mi'`, `imperialOf('pct') === 'pct'`, `imperialOf('s') === 's'`, `imperialOf('h') === 'h'`; `fromSI(toSI(2, 'h'), 's') === 7200`; `unitLabel('N_m') === 'N·m'`; `defaultUnits('torque')` is `{ metric: 'N_m', imperial: 'lb_ft' }`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/core/units.test.ts` — Expected: FAIL (unknown unit).
- [ ] **Step 3: Implement.** Factors: `N_m` 1, `lb_ft` 1.3558179483314004, `L_100km` 1, `gal_us_100mi` = 3.785411784 / 1.609344 (US gal per 100 mi → L per 100 km), `pct` 1, `s` 1, `h` 3600. Defaults: torque `['N_m','lb_ft',0]`, fuel_consumption `['L_100km','gal_us_100mi',0]`, percent `['pct','pct',0]`, time `['s','s',0]`.
- [ ] **Step 4: Run** the test file and `npx tsc -b --noEmit` — Expected: PASS, no type errors (then delete any `tsconfig.tsbuildinfo` it leaves).
- [ ] **Step 5: Commit** `feat(units): torque, fuel consumption, percent and time`.

### Task 2: Guide text in empty notes boxes

**Files:**
- Modify: `package.json` / `package-lock.json` (`@tiptap/extensions` `3.35.1`, exact)
- Modify: `src/core/domain/types.ts` (`RichTextConfig = { placeholder?: string }`, added to `FieldConfig`)
- Modify: `src/core/builtin/dsl.ts` (`rich(key, label, o: Opts & { placeholder?: string } = {})` puts `placeholder` in config only when given)
- Modify: `src/ui/fields/RichTextField.tsx` (adds `Placeholder.configure({ placeholder: <config placeholder or ''> })` to `extensions`)
- Modify: `src/ui/styles.css` (grey, multi-line `::before` from `data-placeholder` on the empty first paragraph; `white-space: pre-line; pointer-events: none`)
- Test: `tests/unit/ui/rich-text.test.tsx` (or the existing rich-text UI test file)

**Interfaces:**
- Produces: `rich(..., { placeholder })`; rich-text config `{ placeholder?: string }`.

- [ ] **Step 1: Write the failing test** `shows the guide text while a notes box is empty`: render a card whose type has a rich field with `config.placeholder = '• Engine\n• Transmission'`; expect the editor's empty paragraph to have `data-placeholder` equal to that text; type "Maybach"; expect no element with `data-placeholder` inside that editor and the saved value not to contain "Engine". Second test: a rich field without a placeholder renders no `data-placeholder`, or an empty one.
- [ ] **Step 2: Run** the test — Expected: FAIL (no `data-placeholder`).
- [ ] **Step 3: Implement** as listed in Files.
- [ ] **Step 4: Run** the test file and the other rich-text / citation UI tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(notes): guide text in empty rich-text fields`.

### Task 3: The new Tank definition

**Files:**
- Create: `src/core/builtin/legacy/tank-v1.ts` — today's `TANK_GROUPS` moved here verbatim as `LEGACY_TANK_GROUPS`, today's `TANK` as `LEGACY_TANK`, and `LEGACY_DEFS: BuiltinDefs` (current lists + shared groups + legacy tank groups + the other types' groups; types with `LEGACY_TANK` in place of `TANK`).
- Modify: `src/core/builtin/types/tank.ts` — twelve groups per spec §5 (keys and labels per Global Constraints), guide text per section, `TANK.groups` = the twelve keys in order.
- Modify: `src/core/builtin/groups.ts` — none of its definitions change; Tank just stops listing them.
- Modify: `src/core/builtin/choice-lists.ts` — new lists `steering_types`, `fire_suppression`, `loading`, `traverse_drives`, `rangefinders`, `night_vision`, `ammo_storage`, `variant_kinds`, `acquisition` (items exactly as spec §5); `armor_types` gains `Welded` and `['applique', 'Appliqué']`.
- Modify: `src/core/builtin/index.ts` — export `BuiltinDefs = { lists: BuiltinChoiceList[]; groups: BuiltinGroup[]; types: BuiltinType[] }` and `CURRENT_DEFS`.
- Modify: `src/core/builtin/install.ts` — `installBuiltins(db, ids, clock, defs: BuiltinDefs = CURRENT_DEFS)`.
- Test: `tests/unit/core/builtin.test.ts` (update "attaches tank groups in order" and any old-section assertions; add the tests below), and fix other unit tests that named old sections (`compare.test.ts`, `type-edit-repo.test.ts`, `card-view.test.tsx`, `type-editor.test.tsx`) to the new section keys without changing what they prove.

**Interfaces:**
- Consumes: Task 1 units (`N_m`, `L_100km`, `pct`, `s`, `h`); Task 2 `rich(..., { placeholder })`.
- Produces: `TANK_SECTION_KEYS: readonly string[]` (the twelve, in order) exported from `types/tank.ts`; `LEGACY_TANK_GROUPS`, `LEGACY_TANK`, `LEGACY_DEFS`; `BuiltinDefs`, `CURRENT_DEFS`; `installBuiltins(db, ids, clock, defs?)`.

Guide text: each notes field's `placeholder` is that section's bullets from spec Appendix A, one per line, each starting "• ". Sections 1, 8 and 11 add one line naming the relation to use (Successor of; Variant of / Derived from / Shares chassis with; Faced in combat / Designed to counter). Section 3's guide says fuel comes from the linked Engine card; section 5's says caliber, ammunition and penetration live on the Gun card.

Label changes on moved fields (new installs only; existing renames are Task 4's): `alt_names` "Other designations, prototype and pilot names", `nickname` "Nicknames", `designers` "Design team", `eras` "Era", `history` "Identity and history notes", `assessment` "Combat record notes", `personal_notes` "Comparison and assessment notes", engines column `power_each` "Power, gross (each)", `ammo_stowage` "Ammunition carried", `smoke` "Smoke dischargers".

- [ ] **Step 1: Write the failing tests** in `builtin.test.ts`:
  - `gives Tank the owner's twelve sections in order`: `TANK.groups` equals `TANK_SECTION_KEYS`, and installed Tank's group labels equal the twelve labels in Global Constraints.
  - `keeps every field key Tank had`: every top-level field key in `LEGACY_TANK.groups` (resolved through `LEGACY_DEFS.groups`) appears among the new Tank's field keys.
  - `adds the new fields`: new Tank keys include `production_start`, `production_end`, `unit_cost`, `production`, `crew_positions`, `empty_weight`, `ground_clearance`, `gears_forward`, `gears_reverse`, `steering`, `fuel_capacity`, `fuel_consumption`, `track_width`, `road_wheels`, `gradient`, `side_slope`, `trench`, `vertical_step`, `fording`, `fording_snorkel`, `turning_radius`, `pivot_steer`, `amphibious`, `air_transportable`, `engine_change_time`, `weak_points`, `fire_suppression`, `loading`, `reload_time`, `practical_rof`, `elevation`, `depression`, `traverse_drive`, `traverse_time`, `rangefinder`, `night_vision`, `radio`, `ammo_storage`, `ammo_location`, `variants`, `upgrades`, `survivors`; and does not include `fuel`, `ammo_load` or `rate_of_fire`.
  - `ends every section with its notes box`: the last field of each of the twelve sections is `rich_text`, labelled "<section label> notes", with a non-empty `placeholder`.
  - `labels are unique on Tank` (case-folded).
  - `engines rows gain net power and torque; operators gain quantity and acquired`.
  - `Wikipedia import still fills Tank` (Review Focus 5): `importableKeys()` ∩ new Tank keys ⊇ `crew`, `combat_weight`, `length_hull`, `length_gun`, `width`, `height`, `speed_road`, `speed_offroad`, `range_road`, `range_offroad`, `engines`, `main_guns`, `secondary_weapons`, `suspension`, `transmission`, `number_built`, `nations`; and Tank has no key `rate_of_fire`.
  - `Aircraft still shows the shared sections` (its groups unchanged).
- [ ] **Step 2: Run** `npx vitest run tests/unit/core/builtin.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the files above. Existing structure checks in this file (groups exist, keys unique, choice lists exist, computed inputs resolve) must pass for the new Tank too.
- [ ] **Step 4: Run** `npx vitest run` (whole suite) — Expected: all pass. Tests that named old Tank sections are updated to the new keys; a test whose point no longer applies to Tank moves to Aircraft rather than being deleted.
- [ ] **Step 5: Commit** `feat(tank): twelve sections in the owner's order`.

### Task 4: Upgrade existing libraries

**Files:**
- Create: `src/core/builtin/upgrade-tank.ts`
- Modify: `src/core/bootstrap.ts` (call it right after `installBuiltins`)
- Modify: `src/core/search/index-store.ts` (`INDEX_VERSION = 3`, so every card is re-indexed once)
- Test: `tests/unit/core/upgrade-tank.test.ts`

**Interfaces:**
- Consumes: `LEGACY_TANK_GROUPS`, `LEGACY_TANK`, `LEGACY_DEFS`, `TANK_SECTION_KEYS`, `installBuiltins(db, ids, clock, defs?)` (Task 3).
- Produces: `upgradeTankSections(db: SqlDriver, ids: IdGen, clock: Clock): Promise<'upgraded' | 'already'>`; setting key `TANK_SECTIONS_SETTING = 'upgrade.tank_sections'` (value `"1"`).

Behaviour (spec §9), all in one transaction, the marker written inside it:
1. Marker present → return `'already'` without touching anything.
2. Soft-delete (`deleted_at`) Tank's `card_type_group` links to the six shared sections and the four legacy tank sections.
3. Set link `sort_order`: the twelve in order 0–11; the owner's own sections (non-built-in groups) linked to Tank follow in their previous relative order.
4. For each moved built-in field (same key in a legacy section and a new section): when the old label differs from its legacy built-in label (from `LEGACY_*` definitions), copy the old label; copy `hidden = 1`.
5. Owner fields (`is_builtin = 0`, not deleted) in a legacy section: tank-only legacy section (`tank_offense` → `tank_s05_firepower`, `tank_defense` → `tank_s04_armor`, `tank_mobility` → `tank_s03_mobility`, `tank_crew_dims` → `tank_s02_specs`) → move the row (`field_group_id`) to the end of the new section; shared section (`identity`, `origin`, `service`, `history` → `tank_s01_identity`; `track_record` → `tank_s07_combat`; `assessment` → `tank_s11_assessment`) → insert a copy with the same key, label, kind, config, help and hidden flag at the end of the new section; the original stays for other types.
6. Soft-delete the four legacy tank-only sections (`field_group.deleted_at`).
7. Write the marker; return `'upgraded'`.

A library with no legacy links (fresh install) still gets the marker and returns `'upgraded'` without other changes. No `card.data` is written.

- [ ] **Step 1: Write the failing tests.** Each builds an old library with `installBuiltins(db, ids, clock, LEGACY_DEFS)`, then runs `installBuiltins(db, ids, clock)` and `upgradeTankSections`, then reads the type through `createRepositories(db).cardTypes`:
  - `shows a tank's values in the new sections`: an old Tank card with `crew`, `combat_weight`, `history`, `armor` rows and `personal_notes` → after upgrade the type's groups are the twelve (keys in order) and those keys sit in sections 2, 2, 1, 4 and 11; the card's `data` is byte-identical to before.
  - `carries the owner's renamed labels and hidden fields` (Review Focus 3): rename `crew` to "Crew size" and hide `nbc` on the old library; set a value on `nbc` → after upgrade `crew` is labelled "Crew size", `nbc` is hidden, and the card still holds the `nbc` value. Unrenamed `nickname` gets the new label "Nicknames".
  - `moves and copies the owner's own fields`: owner field in `tank_mobility` ("Fuel type") ends up in `tank_s03_mobility`; owner field in shared `origin` ("Factory code") is in `tank_s01_identity` on Tank and still in `origin` on Aircraft.
  - `keeps the owner's own sections after the twelve`: an owner section attached to old Tank is the 13th section afterwards.
  - `survives a renamed label that clashes with a new one` (Review Focus 1): rename `crew` to "Crew positions" → upgrade returns `'upgraded'`, both fields present.
  - `runs once` (Review Focus 2): second call returns `'already'`; after the owner attaches a section, a third call changes nothing.
  - `a fresh library only gets the marker`: fresh `installBuiltins` then upgrade → `'upgraded'`, Tank's links unchanged, marker set.
  - `Tank's Deleted sections list stays empty` (`repos.typeEdit.deletedSections('tank')` is `[]`) and `Aircraft keeps the shared sections`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/core/upgrade-tank.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `upgrade-tank.ts`; call it in `bootstrap` after `installBuiltins`; bump `INDEX_VERSION` to 3.
- [ ] **Step 4: Run** the test file and `tests/unit/core/bootstrap.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(tank): upgrade existing libraries to the twelve sections`.

### Task 5: Type editor offers no shared sections to Tank

**Files:**
- Modify: `src/core/repo/type-edit-repo.ts` (`sharedSectionsFor(typeKey: string): Promise<string[]>`: for a built-in type, the `COMMON_SECTIONS` its built-in definition lists; for an owner type, all six; `attachSection` refuses a shared section not in that list with "Tank has its own sections for these.", using the type's name)
- Modify: `src/ui/settings/types/SectionList.tsx` (the "Add a shared section back…" options come from `sharedSectionsFor`)
- Test: `tests/unit/repo/type-edit-repo.test.ts`, `tests/unit/ui/type-editor.test.tsx`

**Interfaces:**
- Consumes: `TANK` (Task 3).
- Produces: `TypeEditRepo.sharedSectionsFor(typeKey: string): Promise<string[]>`.

- [ ] **Step 1: Write the failing tests:** `sharedSectionsFor('tank')` is `[]`, for `aircraft` the six, for an owner type the six; `attachSection('tank', 'origin')` rejects with "Tank has its own sections for these."; in the type editor, Tank shows no `attach-section` select, and an owner type that detached `origin` is offered Origin in it.
- [ ] **Step 2: Run** both test files — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both test files — Expected: PASS.
- [ ] **Step 5: Commit** `feat(types): Tank isn't offered the shared sections back`.

### Task 6: Comparisons line fields up by key

**Files:**
- Modify: `src/core/compare/build.ts`
- Test: `tests/unit/core/compare.test.ts`

**Interfaces:**
- Consumes: Tank's new sections (Task 3); `COMMON_SECTIONS` from `src/core/repo/type-edit-repo.ts` (import the constant; move it to a core-level module such as `src/core/builtin/common.ts` if importing the repo into compare creates a cycle).

Rules (spec §9 "Comparisons"): a field key appears in only one section of the comparison, the first section (in card order, then section order) that holds it; each column finds that key in whichever of its own sections holds it, and shows a dash when its type lacks the key or hides it. A followed rows block (Main guns → Gun) skips the six shared sections as well as the parents' sections.

- [ ] **Step 1: Write the failing tests:**
  - `lines a tank and an aircraft up by key`: Tank (nations DE, number_built 1347, rating 8) vs Aircraft (nations DE, number_built 33984, rating 7) → one row each for `nations`, `number_built`, `rating`, each with two filled cells, under the Tank's sections ("Identity and history", "Comparison and assessment").
  - `follows the main gun without the gun's shared sections`: a Tank whose `main_guns` row links a Gun card with `nations` and `caliber` → the followed block has `caliber` and no row from Identity, Origin, Service, History or Assessment.
  - `lines up a custom type copied from the old Tank` (Review Focus 4): an owner type with a section `copiedFrom: 'tank_crew_dims'` holding `crew` vs a new Tank with `crew` → one `crew` row with both cells filled.
- [ ] **Step 2: Run** `npx vitest run tests/unit/core/compare.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** in `unionGroups` / `colsForField` (find a column's field by key across its type's groups; drop keys already placed in an earlier section).
- [ ] **Step 4: Run** the compare unit and UI tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(compare): line fields up by key across sections`.

### Task 7: Empty sections start collapsed

**Files:**
- Modify: `src/ui/card/CardView.tsx` (`useCollapsed`: a section with no stored state is collapsed when the card has at least one filled field and none of this section's visible fields is filled; otherwise open. Stored state wins.)
- Test: `tests/unit/ui/card-view.test.tsx`

**Interfaces:**
- Consumes: `isFieldEmpty(f, card)` from `src/ui/card/Section.tsx`.

Ruling recorded here: a brand-new card (nothing filled anywhere) shows every section open, so filling in a new card isn't twelve extra clicks; the spec's rule applies once anything is filled.

- [ ] **Step 1: Write the failing tests:** a Tank card with only `crew` filled → "Basic specs" `aria-expanded="true"`, "Mobility" `aria-expanded="false"`; a new Tank card with nothing filled → every section open; after clicking "Mobility" open, then re-rendering the card → it stays open (stored state wins).
- [ ] **Step 2: Run** the test — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run --project ui` — Expected: PASS; UI tests that edit a field in an empty section of a partly filled card open that section first (test change only).
- [ ] **Step 5: Commit** `feat(card): empty sections start collapsed`.

## Finish

- [ ] **Full checks:** `npx vitest run` (all pass), `npm run lint` (exit 0), `npx tsc -b --noEmit` (no errors; delete `tsconfig.tsbuildinfo`), `cd src-tauri && cargo test --lib` (pass), then `npm run test:e2e` (all pass; update E2E steps that click fields in a now-collapsed section or name an old section label).
- [ ] **Changelog:** under `[Unreleased]` → `### Changed`: the Tank card's twelve sections, guide text in empty notes boxes, empty sections starting collapsed, comparisons lining up shared facts, and a line that existing Tank cards keep every value.
- [ ] **Commit and push** `main`.
