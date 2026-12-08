# Phase 6 Round A — Comparison, Units and Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compare 2–4 cards side by side with per-row winners (armor by zone, main gun with best round per distance), save comparisons, switch metric/imperial with per-quantity overrides, and switch light/dark/system theme.

**Architecture:** Comparison rules live in field configs (`better`, `compare`), a pure `buildComparison` in `src/core/compare` turns loaded cards into sections/rows, and the UI renders that model. Unit preferences and theme are rows in a new `setting` table read through a `SettingsRepo`; every value formatter takes `UnitPrefs` and resolves units with `displayUnit`. Theme is a token swap on `<html data-theme>`.

**Tech Stack:** TypeScript strict, React 19, TanStack Query, React Router, React Flow, SQLite (Rust bridge / `node:sqlite` in tests), Vitest (node core, jsdom ui), Playwright over CDP.

**Spec:** `docs/superpowers/specs/2026-12-08-phase-6a-comparison-units-theme-design.md`

## Global Constraints

- Business logic in `src/core` with no Tauri/React imports; no SQL in `src/ui`; data access through repositories.
- Every new table: `id TEXT PRIMARY KEY`, `created_at`, `updated_at`, `deleted_at` (soft delete).
- Next migration is `006`; migrations run in a transaction after a snapshot (existing runner).
- Stored values stay SI; switching units never rewrites stored data.
- No hard-coded Tank/Aircraft logic in comparison: rules come from field configs.
- Never highlight a winner when fewer than two cards have a value; ties all highlighted (equal within 1e-9 relative).
- Max 4 compared cards; a saved comparison holds 1–4 card ids.
- Theme choices `'light' | 'dark' | 'system'`, default `'system'`; unit system default `'metric'`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; commit to `main`.
- Copy (exact): "Compare", "Compare with…", "Add card", "Add a card to compare.", "Pick up to 4 cards to compare", "Hide empty rows", "Differences only", "Save comparison", "Comparisons", "Units", "Appearance", "Light", "Dark", "Follow Windows", "Metric", "Imperial", "Follow metric/imperial", deleted card suffix " (deleted)".

## Review Focus

1. A saved comparison whose card was hard-deleted (e.g. sample data purged) — the page opens with that column left out, no error.
2. A followed gun reference pointing at a deleted gun, or a gun with no ammunition — gun rows show "—", no crash.
3. A comparison URL with unknown ids, duplicates or more than 4 ids — unknown ids dropped, duplicates collapsed, first 4 kept.
4. A corrupt or unknown stored setting value (theme `"purple"`, unit prefs missing keys) — falls back to defaults.
5. `localStorage` unavailable (throws) — theme still applies from the DB; comparison view options fall back to defaults.

Each line has its test in the owning task (Tasks 2, 5, 6, 8).

---

## File structure

- `src/core/units/units.ts` — add units `yd`, `ft_s`, `kW_t`; move the metric→imperial map here (`imperialOf`).
- `src/core/units/prefs.ts` (new) — `UnitPrefs`, defaults, override choices, `displayUnit`, `sanitizeUnitPrefs`.
- `src/core/builtin/dsl.ts`, `src/core/builtin/types/*.ts`, `src/core/builtin/groups.ts` — quantity/imperial fixes, `better`, `compare`.
- `src/core/domain/types.ts` — `velocity` quantity, `better`, `RowsCompare`.
- `src/core/db/migrations/006_comparison_settings.ts` (new), `index.ts`.
- `src/core/repo/settings-repo.ts`, `src/core/repo/comparison-repo.ts` (new), `src/core/repo/index.ts`.
- `src/core/fields/format-value.ts` (new) — shared cell formatter extracted from `annotation/linked.ts`.
- `src/core/compare/build.ts`, `src/core/compare/load.ts` (new).
- `src/core/sample/sample-data.ts` — turret armor and penetration for showcase guns.
- `src/ui/settings/UnitsSettings.tsx`, `src/ui/settings/AppearanceSettings.tsx` (new), `SettingsView.tsx`.
- `src/ui/theme.ts` (new) — apply/persist theme; `index.html` inline pre-paint script.
- `src/ui/compare/ComparePage.tsx`, `CompareTable.tsx`, `AddCardColumn.tsx` (new); `App.tsx`, `Sidebar.tsx`, `SelectionBar.tsx`, `CardView.tsx`, `queries.ts`.
- `src/ui/styles.css` — tokens, dark palette, comparison styles.
- Tests: `tests/unit/core/units.test.ts`, `tests/unit/core/compare.test.ts` (new), `tests/unit/core/builtin.test.ts`, `tests/unit/core/linked.test.ts`, `tests/unit/repo/settings-comparison-repo.test.ts` (new), `tests/unit/db/migrate.test.ts`, `tests/unit/ui/units-settings.test.tsx` (new), `tests/unit/ui/compare.test.tsx` (new), `tests/unit/ui/theme.test.tsx` (new), `tests/e2e/phase6a.spec.ts` (new).

---

### Task 1: Units core — new units, quantity fixes, `displayUnit`

**Files:**
- Modify: `src/core/units/units.ts`, `src/core/domain/types.ts`, `src/core/builtin/dsl.ts`, `src/core/builtin/types/aircraft.ts:60`, `src/core/builtin/types/reference-types.ts:17-19`
- Create: `src/core/units/prefs.ts`
- Test: `tests/unit/core/units.test.ts`, `tests/unit/core/builtin.test.ts`

**Interfaces:**
- Produces:
  - `Quantity` gains `'velocity'`.
  - `UNITS` gains `yd: ('yd','length',0.9144)`, `ft_s: ('ft/s','velocity',0.3048)`, `kW_t: ('kW/t','power_to_weight',1)`.
  - `imperialOf(metric: string): string` in `units.ts` (the map now in `dsl.ts`, plus `m_s: 'ft_min'` unchanged).
  - `type OverridableQuantity = 'power' | 'speed' | 'force' | 'pressure'`
  - `type UnitPrefs = { system: UnitSystem; overrides: Partial<Record<OverridableQuantity, string>> }`
  - `DEFAULT_UNIT_PREFS: UnitPrefs = { system: 'metric', overrides: {} }`
  - `UNIT_OVERRIDES: Record<OverridableQuantity, string[]>` = power `['hp_metric','hp_mech','kW']`, speed `['km_h','mph','kn']`, force `['kN','kgf','lbf']`, pressure `['kg_cm2','kPa','psi']`
  - `displayUnit(spec: { quantity: Quantity; unit: Record<UnitSystem, string> }, prefs: UnitPrefs): string`
  - `sanitizeUnitPrefs(x: unknown): UnitPrefs`
  - DSL `num` / `range` options gain `quantity?: Quantity` and `imperial?: string`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/core/units.test.ts`:

```ts
describe('displayUnit', () => {
  const armor = { quantity: 'length' as const, unit: { metric: 'mm', imperial: 'in' } };
  const power = { quantity: 'power' as const, unit: { metric: 'hp_metric', imperial: 'hp_mech' } };
  const ptw = { quantity: 'power_to_weight' as const, unit: { metric: 'hp_t', imperial: 'hp_short_ton' } };
  it('follows the system', () => {
    expect(displayUnit(armor, DEFAULT_UNIT_PREFS)).toBe('mm');
    expect(displayUnit(armor, { system: 'imperial', overrides: {} })).toBe('in');
  });
  it('applies a per-quantity override in either system', () => {
    expect(displayUnit(power, { system: 'imperial', overrides: { power: 'kW' } })).toBe('kW');
    expect(displayUnit(armor, { system: 'metric', overrides: { power: 'kW' } })).toBe('mm');
  });
  it('shows power-to-weight in kW/t when power is overridden to kW', () => {
    expect(displayUnit(ptw, { system: 'metric', overrides: { power: 'kW' } })).toBe('kW_t');
    expect(displayUnit(ptw, { system: 'imperial', overrides: { power: 'hp_metric' } })).toBe('hp_short_ton');
  });
});
describe('sanitizeUnitPrefs', () => {
  it('keeps valid values and drops the rest', () => {
    expect(sanitizeUnitPrefs({ system: 'imperial', overrides: { speed: 'kn', power: 'furlongs', mass: 't' } }))
      .toEqual({ system: 'imperial', overrides: { speed: 'kn' } });
    expect(sanitizeUnitPrefs('garbage')).toEqual(DEFAULT_UNIT_PREFS);
    expect(sanitizeUnitPrefs({ system: 'cubits' })).toEqual(DEFAULT_UNIT_PREFS);
  });
});
it('converts yards, feet per second and kW/t', () => {
  expect(toSI(500, 'yd')).toBeCloseTo(457.2);
  expect(fromSI(780, 'ft_s')).toBeCloseTo(2559.06, 2);
  expect(formatQuantity(20, 'kW_t')).toBe('20 kW/t');
});
```

In `tests/unit/core/builtin.test.ts` add `it('gives velocity, climb rate and penetration distance their own units')` asserting on the installed types: gun `ammunition.muzzle_velocity` config `{ quantity: 'velocity', unit: { metric: 'm_s', imperial: 'ft_s' } }`; aircraft `climb_rate` `{ quantity: 'climb_rate', unit: { metric: 'm_s', imperial: 'ft_min' } }`; gun `ammunition.penetration.distance` `unit: { metric: 'm', imperial: 'yd' }`; tank `speed_road` quantity `speed`.

- [ ] **Step 2: Run** `npx vitest run tests/unit/core/units.test.ts tests/unit/core/builtin.test.ts` — Expected: FAIL (`displayUnit` not exported, configs differ).

- [ ] **Step 3: Implement.** `displayUnit`: if `prefs.overrides[spec.quantity]` exists use it; if `spec.quantity === 'power_to_weight'` and `overrides.power === 'kW'` return `'kW_t'`; else `spec.unit[prefs.system]`. `sanitizeUnitPrefs` accepts only `system ∈ {metric, imperial}` (else returns defaults whole) and override values listed in `UNIT_OVERRIDES` for their key. In the DSL, `num(..., { quantity, imperial })` sets `config.quantity = quantity ?? UNITS[unit].quantity` and `config.unit = { metric: unit, imperial: imperial ?? imperialOf(unit) }`. Field changes: `num('climb_rate', 'Climb rate', 'm_s', { quantity: 'climb_rate' })`, `num('muzzle_velocity', 'Muzzle velocity', 'm_s', { quantity: 'velocity', imperial: 'ft_s' })`, `num('distance', 'Distance', 'm', { imperial: 'yd' })`.

- [ ] **Step 4: Run** the same command — Expected: PASS. Then `npm test` — Expected: all pass (fix any test asserting the old `m_s` → `speed` quantity).

- [ ] **Step 5: Commit** `feat(core): unit preferences, yards and velocity units`.

---

### Task 2: Migration 006, settings and comparison repositories

**Files:**
- Create: `src/core/db/migrations/006_comparison_settings.ts`, `src/core/repo/settings-repo.ts`, `src/core/repo/comparison-repo.ts`
- Modify: `src/core/db/migrations/index.ts`, `src/core/repo/index.ts`
- Test: `tests/unit/repo/settings-comparison-repo.test.ts`, `tests/unit/db/migrate.test.ts`

**Interfaces:**
- Consumes: `UnitPrefs`, `DEFAULT_UNIT_PREFS`, `sanitizeUnitPrefs` (Task 1).
- Produces:
  - Tables `comparison (id, name, card_ids TEXT JSON, created_at, updated_at, deleted_at)` and `setting (id, key TEXT UNIQUE NOT NULL, value TEXT JSON, created_at, updated_at, deleted_at)`.
  - `type ThemeChoice = 'light' | 'dark' | 'system'`
  - `class SettingsRepo { unitPrefs(): Promise<UnitPrefs>; setUnitPrefs(p: UnitPrefs): Promise<void>; theme(): Promise<ThemeChoice>; setTheme(t: ThemeChoice): Promise<void> }` (keys `units`, `theme`; upsert on key).
  - `type Comparison = { id: string; name: string; cardIds: string[] }`
  - `class ComparisonRepo { list(): Promise<Comparison[]> /* live, by name */; get(id): Promise<Comparison | null>; create(name: string, cardIds: string[]): Promise<Comparison>; setCards(id: string, cardIds: string[]): Promise<void>; rename(id: string, name: string): Promise<void>; remove(id: string): Promise<void>; restore(id: string): Promise<void> }`
  - `Repositories` gains `settings: SettingsRepo`, `comparisons: ComparisonRepo`.

- [ ] **Step 1: Write the failing tests** (use `makeTestRepos` from `tests/helpers/test-db`):

```ts
it('stores unit preferences and theme, with defaults and sanitizing', async () => {
  expect(await repos.settings.unitPrefs()).toEqual({ system: 'metric', overrides: {} });
  expect(await repos.settings.theme()).toBe('system');
  await repos.settings.setUnitPrefs({ system: 'imperial', overrides: { speed: 'kn' } });
  await repos.settings.setTheme('dark');
  expect(await repos.settings.unitPrefs()).toEqual({ system: 'imperial', overrides: { speed: 'kn' } });
  expect(await repos.settings.theme()).toBe('dark');
});
it('falls back to defaults for unknown stored values', async () => {
  await db.execute(`INSERT INTO setting (id, key, value, created_at, updated_at) VALUES ('x', 'theme', '"purple"', 't', 't')`);
  expect(await repos.settings.theme()).toBe('system');
});
it('creates, renames, reorders cards, soft-deletes and restores comparisons', async () => {
  const c = await repos.comparisons.create('  Tiger   vs T-34 ', [a, b, a]);
  expect(c).toMatchObject({ name: 'Tiger vs T-34', cardIds: [a, b] });
  await repos.comparisons.setCards(c.id, [b, a, d]);
  expect((await repos.comparisons.get(c.id))!.cardIds).toEqual([b, a, d]);
  await repos.comparisons.rename(c.id, 'Heavy vs medium');
  await repos.comparisons.remove(c.id);
  expect(await repos.comparisons.list()).toEqual([]);
  expect(await repos.comparisons.get(c.id)).toBeNull();
  await repos.comparisons.restore(c.id);
  expect((await repos.comparisons.list()).map((x) => x.name)).toEqual(['Heavy vs medium']);
});
it('refuses empty names and card lists outside 1 to 4', async () => {
  await expect(repos.comparisons.create(' ', [a])).rejects.toThrow('A comparison needs a name');
  await expect(repos.comparisons.create('X', [])).rejects.toThrow('A comparison holds 1 to 4 cards');
  await expect(repos.comparisons.create('X', [a, b, d, e, f])).rejects.toThrow('A comparison holds 1 to 4 cards');
});
```

In `migrate.test.ts`, extend the "upgraded DB" case so a DB at version 5 migrates to 6 and has both tables.

- [ ] **Step 2: Run** `npx vitest run tests/unit/repo/settings-comparison-repo.test.ts tests/unit/db/migrate.test.ts` — Expected: FAIL (no `settings` repo / no table).
- [ ] **Step 3: Implement** the migration, both repos (names trimmed and whitespace-collapsed like `CollectionRepo`; duplicates removed keeping first occurrence before the 1–4 check; `theme()` returns the stored value only if it is one of the three choices; `unitPrefs()` passes the stored JSON through `sanitizeUnitPrefs`), and wire them in `createRepositories`.
- [ ] **Step 4: Run** the same command, then `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): settings and saved comparisons storage`.

---

### Task 3: Comparison rules in field configs

**Files:**
- Modify: `src/core/domain/types.ts`, `src/core/builtin/dsl.ts`, `src/core/builtin/groups.ts`, `src/core/builtin/types/tank.ts`, `aircraft.ts`, `reference-types.ts`
- Test: `tests/unit/core/builtin.test.ts`

**Interfaces:**
- Produces:
  - `NumberConfig.better?: 'higher' | 'lower'`, `ComputedConfig.better?: 'higher' | 'lower'`
  - `type RowsCompare = { match: string; value: string; detail?: string[] } | { follow: string } | { best: { rows: string; by: string[]; value: string; label: string } }`
  - `RowsConfig.compare?: RowsCompare`
  - DSL: `num(..., { better })`, `computed(key, label, calc, inputs, unit, precision?, opts?: { help?: string; better?: 'higher' | 'lower' })` (move today's `help` arg into `opts`), `rows(key, label, columns, opts?: { compare?: RowsCompare })`.

- [ ] **Step 1: Write the failing test** `it('installs comparison rules on built-in fields')` reading types via `repos.cardTypes.get(...)`:
  - tank `armor` config `compare` equals `{ match: 'zone', value: 'effective', detail: ['thickness', 'angle'] }`; tank `main_guns` `compare` equals `{ follow: 'gun' }`; gun `ammunition` `compare` equals `{ best: { rows: 'penetration', by: ['distance', 'plate_angle'], value: 'penetration', label: 'ammo_type' } }`.
  - `better: 'higher'` on: shared `rating`; tank `ammo_stowage`, `power_to_weight`, `speed_road`, `speed_offroad`, `range_road`, `range_offroad`, armor `thickness`, `effective`, `rhae_ke`, `rhae_ce`; aircraft `max_payload`, `hardpoints`, `max_speed`, `ceiling`, `range`, `ferry_range`, `combat_radius`, `climb_rate`, `thrust_to_weight`, `power_to_weight`; gun `caliber`, `barrel_calibers`, `rate_of_fire`, ammunition `muzzle_velocity`, penetration `penetration`; engine `power`, `thrust_dry`, `thrust_ab`.
  - `better: 'lower'` on tank `ground_pressure`, aircraft `wing_loading`.
  - Spot-check no `better` on tank `combat_weight`, `crew`, aircraft `mtow`, armor `angle`, shared `number_built`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/core/builtin.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the types, DSL options and assignments above (exactly that list).
- [ ] **Step 4: Run** the same, then `npm test` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): comparison rules on built-in fields`.

---

### Task 4: Unit preferences everywhere, shared formatter, Units settings

**Files:**
- Create: `src/core/fields/format-value.ts`, `src/ui/settings/UnitsSettings.tsx`
- Modify: `src/core/annotation/linked.ts`, `src/core/repo/library-repo.ts` (`IndexedPath.quantity`), `src/ui/queries.ts`, `src/ui/fields/{types.ts,ScalarFields.tsx,ComputedField.tsx,FieldEditor.tsx,RowsField.tsx}`, `src/ui/card/{CardView.tsx,Section.tsx}`, `src/ui/library/{format.ts,GridView.tsx,TableView.tsx}`, `src/ui/library/filters/{FilterBar.tsx,FilterEditor.tsx}`, `src/ui/gallery/label-context.ts`, `src/ui/settings/SettingsView.tsx`
- Test: `tests/unit/core/linked.test.ts` (update), `tests/unit/ui/units-settings.test.tsx` (new)

**Interfaces:**
- Consumes: `displayUnit`, `UnitPrefs`, `UNIT_OVERRIDES` (Task 1); `repos.settings` (Task 2).
- Produces:
  - `type FormatContext = { units: UnitPrefs; choiceLabel(list: string, key: string): string; cardName(id: string): string }` in `format-value.ts`; `LabelContext` in `linked.ts` becomes an alias of it (`unitSystem` field removed).
  - `formatFieldValue(type: CardType, col: ColumnDef, fv: FieldValue | undefined, ctx: FormatContext): string | null` — moved from `linked.ts`'s private `formatValue` (same output), and `formatComputedValue(col: ColumnDef, value: number | null | undefined, ctx: FormatContext): string | null`.
  - `useUnitPrefs(): UnitPrefs` (query key `['settings', 'units']`, defaults while loading) replaces `useUnitSystem()`; `useSetUnitPrefs()` mutation invalidating `['settings']`.
  - Field editor props: `unitSystem: UnitSystem` → `units: UnitPrefs` throughout `src/ui/fields` and `src/ui/card`.
  - `IndexedPath.quantity?: Quantity` alongside `unit`.

- [ ] **Step 1: Write the failing UI tests** in `tests/unit/ui/units-settings.test.tsx`:

```ts
it('switches the card view to imperial and stores typed inches as SI', async () => {
  // card: tank with armor row thickness 0.1 m and speed_road 40/3.6 m/s
  const { user } = await renderApp('/settings', repos);
  await user.click(await screen.findByTestId('units-system-imperial'));
  await user.click(screen.getByTestId('nav-library')); /* open the card */
  expect(await screen.findByTestId('cell-armor-0-thickness')).toHaveTextContent('3.937008 in');
  expect(screen.getByTestId('field-speed_road')).toHaveTextContent('24.854848 mph');
  // edit thickness to "4" → stored 0.1016
  expect((await repos.cards.get(id))!.data.armor ... thickness.v).toBeCloseTo(0.1016);
});
it('applies a speed override to vehicle speeds but not to muzzle velocity', async () => {
  await repos.settings.setUnitPrefs({ system: 'metric', overrides: { speed: 'kn' } });
  // tank speed_road shows "kn"; a gun's muzzle velocity row still shows "m/s"
});
it('shows filter chips in the displayed unit', async () => {
  await repos.settings.setUnitPrefs({ system: 'imperial', overrides: {} });
  // library with a caliber filter min 0.075 → chip text contains "in"
});
it('labels on annotations follow the unit setting', async () => { /* linked label 'UFP 3.937008 in' */ });
```

(Use the exact text the formatter produces for the values you pick; assert `in`/`mph`/`kn`/`m/s` and the stored SI value.) Update `linked.test.ts` contexts from `unitSystem: 'metric'` to `units: DEFAULT_UNIT_PREFS` and add one imperial expectation.

- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/units-settings.test.tsx tests/unit/core/linked.test.ts` — Expected: FAIL (no units controls / `units` missing).
- [ ] **Step 3: Implement.** Extract the formatter; replace every `cfg.unit[unitSystem]` / `meta.unit[system]` / hard-coded `'mm'`/`'km_h'` in the listed files with `displayUnit(...)` (filters build specs with `{ quantity, unit }` from `IndexedPath`, or `{ quantity: 'length', unit: { metric: 'mm', imperial: 'in' } }` and `{ quantity: 'speed', unit: { metric: 'km_h', imperial: 'mph' } }` for caliber and top speed). `UnitsSettings`: a "Units" section with radios `units-system-metric` / `units-system-imperial` (labels "Metric", "Imperial") and one `<select data-testid="units-override-<quantity>">` per `UNIT_OVERRIDES` key, first option "Follow metric/imperial" (value `""`), options labelled with `unitLabel` (hp metric → "hp (metric)", hp mech → "hp (mechanical)"). Saving writes `repos.settings.setUnitPrefs` and invalidates `['settings']` and `['cards']`.
- [ ] **Step 4: Run** the same, then `npm test`, `npm run typecheck`, `npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): metric/imperial switch with per-quantity overrides`.

---

### Task 5: `buildComparison` (core)

**Files:**
- Create: `src/core/compare/build.ts`
- Test: `tests/unit/core/compare.test.ts`

**Interfaces:**
- Consumes: `FormatContext`, `formatFieldValue`, `formatComputedValue` (Task 4); `displayUnit` (Task 1); `computeCardValues`, `computeRowValue` (`src/core/fields/compute.ts`); `RowsCompare`, `better` (Task 3).
- Produces:

```ts
export type CompareCell = { text: string | null; detail?: string; best?: true; linkId?: string };
export type CompareRow = { key: string; label: string; cells: CompareCell[] };
export type CompareSection = { key: string; label: string; rows: CompareRow[] };
export type ComparisonModel = { sections: CompareSection[] };
export type CompareInput = {
  cards: Card[];                       // 1–4, in column order
  types: Record<string, CardType>;     // by type key, includes types of related cards
  related: Record<string, Card>;       // followed reference targets by id
  ctx: FormatContext;
};
export function buildComparison(input: CompareInput): ComparisonModel;
export function filterRows(model: ComparisonModel, opts: { hideEmpty: boolean; differencesOnly: boolean }): ComparisonModel;
```

Row keys: plain field `<fieldKey>`; matched `<fieldKey>.<choiceKey>`; followed name row `<fieldKey>>name`, followed fields `<fieldKey>><refFieldKey>`; best rows `<prefix><fieldKey>@<round(distanceSI*100)>` plus `/<round(angle*100)>` when a plate angle is set (prefix is `<followFieldKey>>` inside a followed section, empty otherwise). Followed sub-section key `<groupKey>.<fieldKey>`, label = the rows field label, inserted right after its group's section. Matched rows ordered by first appearance (card 1's rows, then new keys from card 2, …). Best rows sorted by distance, then angle. Sections with no rows are dropped.

- [ ] **Step 1: Write the failing tests** in `tests/unit/core/compare.test.ts` (build cards with `makeTestRepos`, load types with `repos.cardTypes.get`, `ctx = { units: DEFAULT_UNIT_PREFS, choiceLabel: <from repos.choices>, cardName: <map> }`):
  - `it('highlights the higher armor per zone and lines zones up by name')`: Tiger armor `[HUF 0.1 m @ 9°, TF 0.1 m @ 0°]`, T-34 `[TF 0.052 @ 0°, HUF 0.045 @ 60°]`; row `armor.hull_upper_front` cells: Tiger best, text starts with "101.25" (effective, mm), `detail` contains "100 mm" and "9°"; T-34 effective "90 mm"; a zone only Tiger has (`hull_side`) gives T-34 cell `text: null`.
  - `it('uses the first row when a card repeats a zone')`.
  - `it('highlights lower ground pressure and all tied values, never a lone value')`: ground pressure 0.9 vs 0.7 kg/cm² → second best; speeds equal → both best; `crew` never best; `number_built` with only one card set → no best.
  - `it('follows the main gun and shows only its own groups')`: section `tank_offense.main_guns` label "Main guns" has rows `main_guns>name` (cells `linkId` = gun ids, text gun names), `main_guns>caliber` (88 mm best vs 76.2 mm), and no row key containing `nations` or `rating`.
  - `it('takes the best round per distance and keeps plate angles apart')`: Tiger gun ammo APCBC `[500 m: 0.110, 1000 m: 0.100]`, HE `[500 m: 0.015]`; T-34 gun APBC `[500 m: 0.069]`, plus `[500 m @ 30°: 0.060]`; row `main_guns>ammunition@50000` label "Penetration at 500 m", Tiger text "110 mm · APCBC" best, T-34 "69 mm · APBC"; row `main_guns>ammunition@50000/3000` label "Penetration at 500 m, 30°" only T-34 has a value, no best; in imperial prefs the 500 m label reads "Penetration at 546.806649 yd".
  - `it('summarises rows without a rule')`: aircraft guns `[2 × MG 131, 1 × MG 151/20, 2 × MG 17, 1 × MG 81Z]` → "2 × MG 131, 1 × MG 151/20, 2 × MG 17 +1 more"; no best.
  - `it('leaves out rich text and shows other types’ rows as dashes')`: tank + aircraft → no `history` row; `max_speed` row tank cell `text: null`, `speed_road` row aircraft cell `text: null`; shared `service_entry` row present.
  - `it('copes with a missing or empty followed gun')`: gun ref to an id absent from `related`, and a gun with no ammunition → no throw; the missing gun's column has `text: null` in every `main_guns>…` row; the empty gun's name row shows its name and its penetration cells are `null`.
  - `filterRows`: hide-empty drops rows whose cells are all `null`; differences-only drops rows where all non-null texts are equal and at least two cells have text.
- [ ] **Step 2: Run** `npx vitest run tests/unit/core/compare.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** per spec §6.1–6.2. Winners compare SI numbers; a cell is best when its number is within `1e-9 * max(1, |best|)` of the best and at least two cells have numbers. Computed columns/fields compute from card data (`computeCardValues` / `computeRowValue`). Text for empty cells is `null` (the UI renders "—").
- [ ] **Step 4: Run** the same — Expected: PASS; `npm run typecheck` clean.
- [ ] **Step 5: Commit** `feat(core): comparison model builder`.

---

### Task 6: Comparison page (unsaved), loading and navigation in

**Files:**
- Create: `src/core/compare/load.ts`, `src/ui/compare/ComparePage.tsx`, `src/ui/compare/CompareTable.tsx`, `src/ui/compare/AddCardColumn.tsx`
- Modify: `src/ui/App.tsx` (routes `compare`, `compare/:id`), `src/ui/library/SelectionBar.tsx`, `src/ui/card/CardView.tsx` (header button), `src/ui/styles.css`
- Test: `tests/unit/ui/compare.test.tsx`

**Interfaces:**
- Consumes: `buildComparison`, `filterRows` (Task 5); `useUnitPrefs`, `FormatContext` (Task 4); `Combo` (`src/ui/fields/Combo.tsx`) for the Add box.
- Produces:
  - `parseCompareIds(param: string | null): string[]` (split on ",", trim, drop empties and duplicates, first 4) in `load.ts`.
  - `loadCompareInput(repos: Pick<Repositories, 'cards' | 'cardTypes'>, cardIds: string[]): Promise<{ cards: Card[]; types: Record<string, CardType>; related: Record<string, Card> }>` — cards via `cards.get(id, { includeDeleted: true })`, ids that return null are skipped; related = first-row targets of every `follow` rule, also with `includeDeleted`.
  - Test ids: `compare-page`, `compare-col-<cardId>` (has `data-deleted="true"` when deleted), `compare-remove-<cardId>`, `compare-add` (the Add input), `compare-section-<key>`, `compare-row-<rowKey>`, `compare-cell-<rowKey>-<index>` with `data-best="true"` and `aria-label="Best"` on the marker, `compare-hide-empty`, `compare-differences`, `selection-compare`, `card-compare`, `compare-empty-hint`.
  - `ComparePage` props-free; reads `?cards=` (unsaved) or `:id` (saved, Task 7 completes saving). Changing columns on an unsaved page rewrites `?cards=` with `navigate(..., { replace: true })`.
  - View options persisted under localStorage key `armory.compare.options` as `{ hideEmpty, differencesOnly }`, defaults `{ hideEmpty: true, differencesOnly: false }`, all access in try/catch.

- [ ] **Step 1: Write the failing UI tests** in `tests/unit/ui/compare.test.tsx`:
  - `it('compares cards selected in the library')`: select 2 tanks in the table, `selection-compare` → `compare-page` shows both columns; `compare-cell-armor.hull_upper_front-0` has `data-best="true"`.
  - `it('disables Compare outside 2 to 4 selected cards')`: 1 selected → disabled; 5 selected → disabled with title "Pick up to 4 cards to compare".
  - `it('starts from a card and adds and removes columns')`: `card-compare` on a card → page with 1 column and `compare-empty-hint` "Add a card to compare."; type a name in `compare-add`, pick → 2 columns, URL contains both ids; `compare-remove-<id>` → 1 column; after 4 columns `compare-add` is gone.
  - `it('hides empty rows by default and can show differences only')`: a row empty on every card is absent; untick `compare-hide-empty` → present; tick `compare-differences` → rows with equal values gone.
  - `it('ignores unknown, duplicate and extra ids in the address')`: `/compare?cards=a,a,nope,b,c,d,e` → columns a, b, c, d.
  - `it('keeps working when localStorage throws')`: stub `Storage.prototype.getItem/setItem` to throw → page renders with defaults.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/compare.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** Query key `['cards', 'compare', ids, units]` (under `cards` so card edits invalidate it). Table: sticky label column and header row; header cell shows cover thumb (if any), linked name (`#/card/<id>`), type name and first nation; deleted cards greyed with " (deleted)". Sections collapsible (local state). Empty cells render "—". Card view header: "Compare with…" button navigates to `/compare?cards=<id>` and focuses the Add box. Selection bar: "Compare" button enabled for 2–4 ids.
- [ ] **Step 4: Run** the same, `npm test`, `npm run typecheck`, `npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): comparison page`.

---

### Task 7: Saved comparisons

**Files:**
- Modify: `src/ui/compare/ComparePage.tsx`, `src/ui/shell/Sidebar.tsx`, `src/ui/queries.ts`, `src/ui/library/ViewActions.tsx` (reuse only)
- Test: `tests/unit/ui/compare.test.tsx`

**Interfaces:**
- Consumes: `repos.comparisons` (Task 2); `ViewActions` (`{ name, what, onRename, onDelete }`) and `SaveSmart`-style name prompt.
- Produces: `useComparisons()` (key `['organize', 'comparisons']`); test ids `compare-save`, `compare-save-name`, `compare-save-confirm`, `nav-comparison-<id>`; sidebar section aria-label "Comparisons" with empty text "Save a comparison to keep it here."

- [ ] **Step 1: Write the failing tests:**
  - `it('saves a comparison, lists it in the sidebar and reopens it')`: unsaved page with 2 cards → `compare-save`, name "Tiger vs T-34", confirm → URL `/compare/<id>`, `nav-comparison-<id>` shows the name; navigate away and click it → same 2 columns.
  - `it('saves column changes on a saved comparison right away')`: remove a column on `/compare/<id>` → `repos.comparisons.get(id)` has 1 card id.
  - `it('renames and deletes a saved comparison')` via `ViewActions` → sidebar updates; after delete the sidebar entry is gone and the app navigates to `/`.
  - `it('shows a deleted card greyed and skips a purged one')`: saved comparison of [A, B, C]; soft-delete B, hard-delete C (`repos.maintenance.deleteSamples()` on a sample C) → columns A and "B (deleted)" with `data-deleted="true"`, no error.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/compare.test.tsx` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** On a saved page, column add/remove calls `setCards` then invalidates `['organize', 'comparisons']`; deleting navigates to `/` like collections.
- [ ] **Step 4: Run** the same, `npm test`, `npm run typecheck`, `npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): saved comparisons`.

---

### Task 8: Theme

**Files:**
- Create: `src/ui/theme.ts`, `src/ui/settings/AppearanceSettings.tsx`
- Modify: `src/ui/styles.css`, `index.html`, `src/ui/App.tsx` (apply theme), `src/ui/settings/SettingsView.tsx`, `src/ui/graph/GraphCanvas.tsx` (relation colours → CSS variables, `colorMode`), `src/ui/lineage/LineageCanvas.tsx` (`colorMode`), any inline hex colours in `src/ui/timeline/*`, `src/ui/gallery/*` chrome
- Test: `tests/unit/ui/theme.test.tsx`

**Interfaces:**
- Consumes: `repos.settings.theme/setTheme` (Task 2).
- Produces:
  - `resolveTheme(choice: ThemeChoice, prefersDark: boolean): 'light' | 'dark'`
  - `applyTheme(mode: 'light' | 'dark'): void` — sets `document.documentElement.dataset.theme` and mirrors to localStorage key `armory.theme` (try/catch).
  - `useThemeSync(): void` — reads the setting via query `['settings', 'theme']`, listens to `matchMedia('(prefers-color-scheme: dark)')` changes when the choice is `system`.
  - Radios `theme-light`, `theme-dark`, `theme-system` (labels "Light", "Dark", "Follow Windows") in an "Appearance" section.
  - CSS tokens added for every hard-coded colour; relation colours `--rel-lineage`, `--rel-rival`, `--rel-shared`, `--rel-together`, `--rel-custom`, `--rel-parts`, `--rel-links`; comparison winner `--best-bg`, `--best-ink`.
  - `index.html` inline script (before the module script): reads `armory.theme` in try/catch and sets `data-theme`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/ui/theme.test.tsx`:
  - `it('resolves system to the Windows preference')`: `resolveTheme('system', true)` → `'dark'`, `('light', true)` → `'light'`.
  - `it('applies the stored theme and switches from Settings')`: `setTheme('dark')` → after render `document.documentElement.dataset.theme === 'dark'`; click `theme-light` → `'light'` and `repos.settings.theme()` resolves `'light'`.
  - `it('follows Windows live when set to Follow Windows')`: mock `matchMedia` with a listener; fire change to dark → `data-theme` becomes `dark`.
  - `it('still applies the theme when localStorage throws')`.
  - `it('keeps every colour in a theme token')`: read `src/ui/styles.css` with `fs`, strip the `:root { … }` and `[data-theme="dark"] { … }` blocks, assert no `#[0-9a-fA-F]{3,8}\b`, `rgb(` or `hsl(` remains; also assert no hex colour literal in `src/ui/graph/GraphCanvas.tsx`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/theme.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** Fold each hard-coded colour into a token; add `:root[data-theme="dark"]` redefining all tokens with `color-scheme: dark` (dark gunmetal background, light primer ink, olive lightened for links/actions to keep WCAG AA 4.5:1 text contrast; the signal yellow stays). React Flow gets `colorMode={mode}`. Annotation shape colours and tag/choice colours are not touched.
- [ ] **Step 4: Run** the same, `npm test`, `npm run typecheck`, `npm run lint` — Expected: PASS. Then launch the debug app (`npm run tauri dev` or the E2E build) and look at the card view, library, graph, timeline, comparison and annotation editor in dark mode; fix unreadable spots.
- [ ] **Step 5: Commit** `feat(ui): dark and light themes`.

---

### Task 9: Sample showcase data and E2E acceptance

**Files:**
- Modify: `src/core/sample/sample-data.ts`
- Create: `tests/e2e/phase6a.spec.ts`
- Test: `tests/unit/sample/*` (existing sample tests stay green)

**Interfaces:**
- Consumes: everything above; E2E helpers `launchApp`, `ui(page)` from `tests/e2e/`.

- [ ] **Step 1: Sample data.** `TankSpec` gains optional `turret?: [number, number]` (mm, degrees) added as a "Turret front" armor row; `gun()` gains optional `ammo?: SampleRow[]` written to `ammunition`. Add: Tiger II turret front `[180, 9]`, T-34 (1941) turret front `[45, 0]`; `kwk43` ammunition `{ name: 'PzGr 39/43', ammo_type: 'APCBC', penetration: [{ distance: 500, penetration: mm(185) }, { distance: 1000, penetration: mm(165) }] }`; `f34` ammunition `{ name: 'BR-350A', ammo_type: 'APBC', penetration: [{ distance: 500, penetration: mm(69) }, { distance: 1000, penetration: mm(61) }] }` (plate angle left unset: published tables mix 0° and 30°). Run `npx vitest run tests/unit/sample` — Expected: PASS.
- [ ] **Step 2: Write the E2E test** `test('compare Tiger II and T-34, imperial, saved, dark theme, survive a restart')`, `test.setTimeout(300_000)`:
  1. Settings → `load-samples`, wait for "Added 20 sample vehicles" (`{ timeout: 30_000 }`).
  2. Library table view: tick Tiger II and T-34 (1941) rows, `selection-compare`.
  3. `compare-cell-armor.hull_upper_front-<tigerIndex>` has `data-best="true"`; `compare-cell-main_guns>ammunition@50000-<tigerIndex>` has text "185 mm · APCBC" and `data-best="true"`; T-34 cell "69 mm · APBC".
  4. Settings → `units-system-imperial`; back to the comparison (browser back) → armor cell text contains " in"; penetration row label contains "yd".
  5. `compare-save`, name "Tiger vs T-34", confirm; Settings → `theme-dark`; `html[data-theme="dark"]`.
  6. `app.restart()`; `html[data-theme="dark"]`; click the sidebar entry with text "Tiger vs T-34"; the same two winners hold; armor cell still contains " in".
- [ ] **Step 3: Run** `npm run test:e2e` (about 7 min; run in the background and wait for completion) — Expected: all E2E specs pass (13 tests).
- [ ] **Step 4: Commit** `test(e2e): Phase 6 Round A comparison, units and theme`.
