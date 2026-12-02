# Phase 1 — Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Tauri desktop app where the owner can create, edit, soft-delete and reopen full Tank, Aircraft, Gun, Engine and Conflict cards, with types and fields stored as data.

**Architecture:** Plain TypeScript core (`src/core`) holds domain, field system, units, calculators, migrations and repositories, and talks to SQLite through a `SqlDriver` interface. The app implements the driver with a ~150-line Rust bridge (rusqlite, one connection); tests implement it with Node's built-in `node:sqlite`. React UI reaches data only through repositories provided by context.

**Tech Stack:** Tauri 2.13, Rust (rusqlite 0.43 `bundled`), React 19.3, Vite 8, TypeScript 6.0 strict, TanStack Query 5, React Router 8, Tailwind 4 + Radix primitives, TipTap 3.35, uuid 14 (v7), Vitest 5 (+ Testing Library, jsdom), Playwright 1.65, ESLint 10 + typescript-eslint 8.

**Spec:** `docs/superpowers/specs/2026-12-02-armory-codex-design.md` (sections cited as §N).

## Global Constraints

- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`. TypeScript pinned to `~6.0.3` (typescript-eslint 8.74 supports `<6.1`).
- `src/core/**` imports nothing from `@tauri-apps/*`, `react`, `src/ui`, `src/platform`, or the DOM. Enforced by ESLint `no-restricted-imports`.
- No SQL strings outside `src/core/db`, `src/core/repo`, `src/platform`, `src-tauri`.
- Every table row: `id TEXT PRIMARY KEY` (UUIDv7), `created_at TEXT`, `updated_at TEXT` (ISO-8601 UTC with ms, set by repositories), `deleted_at TEXT NULL`.
- Stored numbers in SI except angles (degrees), wing loading (kg/m²), rate of fire (rounds/min) — §7.3.
- Armor angle default reference is vertical; effective = t / cos(θ_vertical) — §5.
- Only required card field: name (default `Untitled <Type name>`).
- App identity: product name `Armory Codex`, identifier `com.armorycodex.desktop`, Rust crate `armory_codex`, binary `armory-codex`.
- Library folder: `<appDataDir>/library/` holding `armory.db`, `media/`, `snapshots/`; overridden by env var `ARMORY_LIBRARY_DIR` (tests, E2E).
- UI language English. Phase 1 displays metric units only.
- Commits: conventional style (`feat:`, `test:`, `chore:`, `docs:`), each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Git author identity must be configured in the repo before Task 1's commit.

## Review Focus

1. **Locale-ish number input** ("1,347", "75.5", "~1300", "abc") — thousands commas accepted, a leading `~` sets approx, garbage shows an inline error and is not saved. Test in Task 11.
2. **App closed right after typing** — the last edit must survive. Editors save on blur and on a 400 ms debounce; the shell flushes pending saves on `beforeunload`. Test in Task 14 (type then restart immediately).
3. **Deleting a card others reference** (delete the 8.8 cm KwK 36 gun used by Tiger I) — Tiger I still opens and shows "8.8 cm KwK 36 (deleted)"; restore brings it back. Test in Task 8 and Task 13.
4. **Duplicate quick-add** ("Henschel" then " henschel") — reuses the existing choice item. Test in Task 8.
5. **Non-ASCII names** ("ИС-2", "Škoda", "Panzerkampfwagen VI Ausf. E") — name search is case- and diacritic-insensitive (SQLite `LIKE` is ASCII-only, so search uses a folded `name_fold` column computed in TS). Test in Task 8.

---

## File Structure

```
package.json, tsconfig.json, vite.config.ts, vitest.config.ts, eslint.config.js,
playwright.config.ts, index.html, .gitignore, CHANGELOG.md, README.md
src/
  main.tsx                      React entry (Tauri platform)
  core/
    ids.ts                      IdGen, Clock, default impls
    text.ts                     foldText()
    db/driver.ts                SqlDriver, SqlValue, SqlRow
    db/migrate.ts               Migration, runMigrations()
    db/migrations/001_init.ts   schema
    domain/types.ts             CardType, FieldGroup, FieldDef, FieldValue, Card, ...
    domain/fuzzy-date.ts        FuzzyDate helpers
    units/units.ts              unit table + conversion
    units/format.ts             formatQuantity(), parseNumberInput()
    calc/calculators.ts         calculator registry
    fields/normalize.ts         normalizeValue()
    fields/refs.ts              extractRefs()
    fields/compute.ts           computeCardValues(), computeRowValue()
    builtin/choice-lists.ts     built-in choice lists
    builtin/groups.ts           shared field groups
    builtin/types/{tank,aircraft,gun,engine,conflict}.ts
    builtin/install.ts          installBuiltins()
    repo/card-type-repo.ts
    repo/choice-repo.ts
    repo/card-repo.ts
    repo/index.ts               createRepositories(), Repositories
    snapshot.ts                 planSnapshot(), runSnapshot(), FileSystem
    bootstrap.ts                bootstrap()
  platform/
    node/node-driver.ts         NodeSqlDriver
    node/node-fs.ts             NodeFileSystem
    tauri/tauri-driver.ts       TauriSqlDriver
    tauri/tauri-fs.ts           TauriFileSystem
    tauri/platform.ts           createTauriPlatform()
  ui/
    App.tsx, router.tsx, repo-context.tsx, queries.ts, pending-saves.ts
    shell/Sidebar.tsx, shell/NewCardDialog.tsx
    card/CardView.tsx, card/Section.tsx, card/LinkedPanel.tsx, card/UndoToast.tsx
    fields/FieldEditor.tsx + one file per kind (TextField, NumberField, RangeField,
      DateField, ChoiceField, ReferenceField, ComputedField, RowsField, RichTextField)
    styles.css
src-tauri/
  Cargo.toml, tauri.conf.json, build.rs, capabilities/default.json
  src/main.rs, src/lib.rs, src/db.rs, src/fs.rs
tests/
  unit/**.test.ts(x)            Vitest
  helpers/test-db.ts            makeTestRepos()
  e2e/app.ts                    launch/restart harness
  e2e/phase1.spec.ts
docs/sync-plan.md
```

---

### Task 1: Project scaffold

**Files:**
- Create: everything at repo root listed above, `src/main.tsx`, `src/ui/App.tsx` (placeholder "Armory Codex"), `src-tauri/*`, `tests/unit/smoke.test.ts`

**Interfaces:**
- Produces: npm scripts `dev`, `build`, `typecheck` (`tsc --noEmit`), `lint`, `test` (`vitest run`), `test:e2e` (`playwright test`), `tauri`, `app:build` (`tauri build --debug --no-bundle`).

- [ ] **Step 1:** `git init`; write `.gitignore` (`node_modules`, `dist`, `src-tauri/target`, `test-results`, `playwright-report`, `*.db`, `.env*`).
- [ ] **Step 2:** Create the Vite React TS app by hand (not via `create-tauri-app`, to keep the layout above). Install pinned deps from Tech Stack. `tsconfig.json`: strict + `noUncheckedIndexedAccess`, `moduleResolution: bundler`, `jsx: react-jsx`, paths none.
- [ ] **Step 3:** Add `src-tauri` with `tauri = "2.13"`, `tauri-build = "2.13"`, `serde`, `serde_json`; `tauri.conf.json` with identity from Global Constraints, `build.frontendDist: "../dist"`, `devUrl: http://localhost:1420`, one window 1400×900 titled "Armory Codex". Vite on port 1420, `strictPort`.
- [ ] **Step 4:** `eslint.config.js` with typescript-eslint recommended-type-checked and the two `no-restricted-imports` blocks from Global Constraints (one scoped to `src/core/**`, one to `src/ui/**` forbidding `src/platform/**` except `src/platform/tauri/platform.ts` is only imported from `src/main.tsx`).
- [ ] **Step 5:** `vitest.config.ts`: `environment: 'node'` default, `environmentMatchGlobs` → `jsdom` for `tests/unit/ui/**`. Smoke test asserts `1 + 1 === 2` and that `import('node:sqlite')` resolves.
- [ ] **Step 6: Verify** — `npm run typecheck && npm run lint && npm test` all exit 0; `cargo check --manifest-path src-tauri/Cargo.toml` exits 0; `npm run tauri dev` opens a window showing "Armory Codex" (close it).
- [ ] **Step 7: Commit** — `chore: scaffold Tauri + React + TypeScript project`.

---

### Task 2: SQL driver interface, Node driver, migration runner

**Files:**
- Create: `src/core/db/driver.ts`, `src/core/db/migrate.ts`, `src/platform/node/node-driver.ts`
- Test: `tests/unit/db/node-driver.test.ts`, `tests/unit/db/migrate.test.ts`

**Interfaces:**
- Produces:
```ts
export type SqlValue = string | number | null | Uint8Array;
export type SqlRow = Record<string, SqlValue>;
export interface SqlDriver {
  query<T extends SqlRow = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<{ changes: number; lastInsertRowid: number }>;
  exec(sql: string): Promise<void>;                        // multi-statement, no params
  transaction<T>(fn: () => Promise<T>): Promise<T>;        // serialized; nested call joins outer
  backup(destPath: string): Promise<void>;
  close(): Promise<void>;
}
export interface Migration { version: number; name: string; up(db: SqlDriver): Promise<void> }
export function runMigrations(db: SqlDriver, migrations: Migration[], beforeMigrate?: (from: number) => Promise<void>): Promise<{ from: number; to: number }>;
export class NodeSqlDriver implements SqlDriver { static open(path: string): NodeSqlDriver } // ':memory:' allowed
```

- [ ] **Step 1: Write failing tests**
  - `node-driver`: `query` returns rows with `?` params; `execute` returns `changes`; `transaction` commits on resolve and rolls back on throw (row count unchanged, error rethrown); two concurrent `transaction` calls run one after the other (second sees first's write); nested `transaction` inside a transaction does not issue a second `BEGIN`; `backup` writes a file that `NodeSqlDriver.open` can read; FTS5 `MATCH` works.
  - `migrate`: on empty DB runs 1..N in order and sets `PRAGMA user_version` to N; second run is a no-op `{from:N,to:N}`; failing migration rolls back and leaves `user_version` unchanged; `beforeMigrate` called with `from` only when migrations are pending.
- [ ] **Step 2: Run** `npx vitest run tests/unit/db` — FAIL (modules missing).
- [ ] **Step 3: Implement.** Node driver wraps `DatabaseSync`, sets `journal_mode=WAL` (file DBs), `foreign_keys=ON`; serializes transactions with a promise-chain mutex; nested calls detected with a depth counter. `backup` uses `node:sqlite` `backup()`. Each migration runs inside `transaction`, followed by `PRAGMA user_version = <version>`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): SqlDriver interface, Node driver and migration runner`.

---

### Task 3: Rust SQL bridge and Tauri driver

**Files:**
- Create: `src-tauri/src/db.rs`, `src-tauri/src/fs.rs`, modify `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml` (`rusqlite = { version = "0.43", features = ["bundled", "backup"] }`)
- Create: `src/platform/tauri/tauri-driver.ts`, `src/platform/tauri/tauri-fs.ts`
- Test: Rust `#[cfg(test)] mod tests` in `db.rs` and `fs.rs`

**Interfaces:**
- Produces Tauri commands (all `Result<_, String>`):
  `db_open(path: String)`, `db_query(sql: String, params: Vec<serde_json::Value>) -> Vec<serde_json::Map>`, `db_execute(sql, params) -> {changes: u64, lastInsertRowid: i64}`, `db_exec(sql)`, `db_begin()`, `db_commit()`, `db_rollback()`, `db_backup(dest: String)`, `db_close()`,
  `library_dir() -> String` (env `ARMORY_LIBRARY_DIR` else `app_data_dir()/library`, created if missing),
  `fs_list_dir(path) -> Vec<String>` (file names), `fs_remove(path)`, `fs_mkdirp(path)`.
- JSON mapping: SQLite INTEGER→number, REAL→number, TEXT→string, NULL→null, BLOB→array of bytes; params the reverse (bool→0/1).
- `TauriSqlDriver implements SqlDriver` calling those commands via `invoke`, with the same promise-chain mutex and depth counter as the Node driver. `TauriFileSystem implements FileSystem` (Task 9 interface).

- [ ] **Step 1: Write failing Rust tests** for the pure functions under the commands (take `&Connection`): `query_rows` maps each column type; params bind string/number/null; `begin`/`rollback` discards a write; `backup_to` produces a readable file; `fts5_available` returns true; `fs` list/remove/mkdirp in a temp dir.
- [ ] **Step 2: Run** `cargo test --manifest-path src-tauri/Cargo.toml` — FAIL.
- [ ] **Step 3: Implement.** One `Mutex<Option<Connection>>` in Tauri managed state; `db_open` sets WAL + foreign keys and errors if `fts5_available` is false. Commands are thin wrappers over the tested functions. Register all commands in `lib.rs`.
- [ ] **Step 4: Run** cargo tests — PASS; `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — `feat(tauri): SQLite bridge and file commands with Tauri driver`.

---

### Task 4: Domain types, IDs, text folding, fuzzy dates, units

**Files:**
- Create: `src/core/ids.ts`, `src/core/text.ts`, `src/core/domain/types.ts`, `src/core/domain/fuzzy-date.ts`, `src/core/units/units.ts`, `src/core/units/format.ts`
- Test: `tests/unit/core/fuzzy-date.test.ts`, `tests/unit/core/units.test.ts`, `tests/unit/core/text.test.ts`

**Interfaces:**
- Produces:
```ts
// ids.ts
export interface IdGen { (): string }               // default: uuid v7
export interface Clock { (): string }               // default: new Date().toISOString()
// text.ts
export function foldText(s: string): string;        // NFKD, strip combining marks, toLocaleLowerCase('und'), collapse spaces, trim
// domain/types.ts
export type FieldKind = 'text'|'rich_text'|'number'|'range'|'date'|'choice'|'reference'|'rows'|'computed';
export type Quantity = 'length'|'mass'|'power'|'force'|'speed'|'climb_rate'|'pressure'|'area'|'volume'|'angle'|'power_to_weight'|'wing_loading'|'rate_of_fire'|'count';
export type UnitSystem = 'metric'|'imperial';
export type TextConfig = { multi?: boolean; placeholder?: string };
export type NumberConfig = { quantity: Quantity; unit: Record<UnitSystem, string>; precision?: number; min?: number };
export type ChoiceConfig = { list?: string; listByType?: 'roles'; multi?: boolean };
export type ReferenceConfig = { targetTypes: string[]; multi?: boolean; quickCreate?: boolean };
export type ColumnDef = { key: string; label: string; kind: FieldKind; config: FieldConfig; help?: string };
export type RowsConfig = { columns: ColumnDef[] };
export type CalculatorKey = 'effectiveArmor'|'powerToWeight'|'wingLoading'|'thrustToWeight';
export type ComputedConfig = { calculator: CalculatorKey; inputs: Record<string, string>; quantity: Quantity; unit: Record<UnitSystem, string>; precision?: number };
export type FieldConfig = TextConfig | NumberConfig | ChoiceConfig | ReferenceConfig | RowsConfig | ComputedConfig | Record<string, never>;
export type FieldDef = ColumnDef & { id: string; sortOrder: number; isBuiltin: boolean; hidden: boolean };
export type FieldGroup = { id: string; key: string; label: string; sortOrder: number; fields: FieldDef[] };
export type CardCategory = 'vehicle'|'reference';
export type CardTypeSummary = { id: string; key: string; name: string; namePlural: string; icon: string; category: CardCategory; isBuiltin: boolean; sortOrder: number };
export type CardType = CardTypeSummary & { groups: FieldGroup[] };
export type FuzzyDate = { y: number; m?: number; d?: number; approx?: true };
export type Citation = { sourceId: string; page?: string; timestamp?: string; note?: string };
export type FieldValue<T = unknown> = { v: T; approx?: true; cites?: Citation[]; imported?: { from: 'wikidata'|'wikipedia'; ref: string; at: string } };
export type Row = { _id: string } & { [col: string]: FieldValue | string };
export type CardData = Record<string, FieldValue>;
export type Card = { id: string; typeId: string; typeKey: string; name: string; data: CardData; coverMediaId: string | null; isSample: boolean; createdAt: string; updatedAt: string; deletedAt: string | null };
export type CardSummary = Pick<Card, 'id'|'typeKey'|'name'|'updatedAt'|'deletedAt'>;
export type ChoiceItem = { id: string; listKey: string; key: string; label: string; sortOrder: number; color: string | null };
// fuzzy-date.ts
export function fuzzySortKey(d: FuzzyDate): number;               // y*10000+(m??0)*100+(d??0)
export function fuzzyBounds(d: FuzzyDate): { start: number; end: number }; // 1942 → 19420101..19421231
export function compareFuzzy(a: FuzzyDate, b: FuzzyDate): number;
export function formatFuzzy(d: FuzzyDate): string;                // "1942", "Aug 1942", "6 Aug 1942", "c. 1942"
export function parseFuzzy(input: string): FuzzyDate | null;      // "1942", "1942-08", "1942-08-06", "~1942", "c. 1942", "c1942"
export function isValidFuzzy(d: FuzzyDate): boolean;              // month 1-12, day valid for month/leap year
// units.ts
export const UNITS: Record<string, { label: string; quantity: Quantity; factor: number }>; // SI = value * factor
export function toSI(value: number, unit: string): number;
export function fromSI(si: number, unit: string): number;
// format.ts
export function formatQuantity(si: number, unit: string, precision?: number): string;   // "100.98 mm", thousands separator ","
export function parseNumberInput(input: string): { value: number; approx: boolean } | { error: string };
```
- Unit keys and factors (exact): `mm 0.001, m 1, km 1000, in 0.0254, ft 0.3048, mi 1609.344, kg 1, t 1000, lb 0.45359237, short_ton 907.18474, W 1, kW 1000, hp_metric 735.49875, hp_mech 745.69987158227, N 1, kN 1000, kgf 9.80665, lbf 4.4482216152605, m_s 1, km_h 1/3.6, mph 0.44704, kn 1852/3600, ft_min 0.00508, Pa 1, kPa 1000, kg_cm2 98066.5, psi 6894.757293168, m2 1, ft2 0.09290304, m3 1, L 0.001, gal_us 0.003785411784, deg 1, W_kg 1, hp_t 0.73549875, hp_short_ton 745.69987158227/907.18474, kg_m2 1, lb_ft2 4.88242763, rpm 1, count 1`. Labels: `hp_metric` → "hp", `hp_mech` → "hp", `kg_cm2` → "kg/cm²", `m_s` → "m/s", `km_h` → "km/h", `hp_t` → "hp/t".

- [ ] **Step 1: Write failing tests**
```ts
expect(fuzzyBounds({ y: 1942 })).toEqual({ start: 19420101, end: 19421231 });
expect(fuzzyBounds({ y: 1944, m: 2 }).end).toBe(19440229);
expect(parseFuzzy('c. 1942')).toEqual({ y: 1942, approx: true });
expect(parseFuzzy('1942-02-30')).toBeNull();
expect(formatFuzzy({ y: 1942, m: 8, d: 6 })).toBe('6 Aug 1942');
expect(fromSI(toSI(700, 'hp_metric'), 'kW')).toBeCloseTo(514.85, 2);
expect(fromSI(toSI(100, 'mm'), 'in')).toBeCloseTo(3.937, 3);
expect(fromSI(toSI(1, 'kg_cm2'), 'psi')).toBeCloseTo(14.223, 3);
expect(formatQuantity(57000, 't', 1)).toBe('57.0 t');
expect(parseNumberInput('1,347')).toEqual({ value: 1347, approx: false });
expect(parseNumberInput('~1300')).toEqual({ value: 1300, approx: true });
expect(parseNumberInput('abc')).toHaveProperty('error');
expect(foldText('  ИС-2 ')).toBe('ис-2');
expect(foldText('Škoda')).toBe('skoda');
```
- [ ] **Step 2: Run** `npx vitest run tests/unit/core` — FAIL.
- [ ] **Step 3: Implement** the signatures above.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): domain types, fuzzy dates, units and text folding`.

---

### Task 5: Calculators

**Files:**
- Create: `src/core/calc/calculators.ts`
- Test: `tests/unit/core/calculators.test.ts`

**Interfaces:**
- Consumes: `CardData`, `Row`, `FieldValue`, `CalculatorKey` (Task 4).
- Produces:
```ts
export type CalcContext = { data: CardData; row?: Row };
export type Calculator = (ctx: CalcContext, inputs: Record<string, string>) => number | null;
export const CALCULATORS: Record<CalculatorKey, Calculator>;
export function effectiveArmor(thicknessM: number, angleDeg: number, ref: 'vertical'|'horizontal'): number | null;
export function powerToWeight(totalPowerW: number, massKg: number): number | null;   // W/kg
export function wingLoading(massKg: number, wingAreaM2: number): number | null;     // kg/m²
export function thrustToWeight(totalThrustN: number, massKg: number): number | null; // g = 9.80665
```
- Input mapping semantics (pinned, used by built-in configs in Task 6):
  - `effectiveArmor`: inputs `{thickness, angle, angleRef}` are column keys read from `ctx.row`; `angleRef` value is a choice item key `vertical`|`horizontal` (missing = vertical).
  - `powerToWeight`: inputs `{engines, mass}`; `engines` is a rows field; total power = Σ row `power_each` × (row `count` ?? 1).
  - `wingLoading`: inputs `{mass, wingArea}` field keys.
  - `thrustToWeight`: inputs `{engines, mass}`; per row thrust = `thrust_ab_each` ?? `thrust_dry_each`, × count; null when no row has thrust.
  - Any missing/non-positive input → `null`. Angle ≥ 90 (after ref conversion) or < 0 → `null`.

- [ ] **Step 1: Write failing tests**
```ts
expect(effectiveArmor(0.100, 8, 'vertical')! * 1000).toBeCloseTo(100.98, 2);      // Tiger I upper hull
expect(effectiveArmor(0.080, 35, 'horizontal')! * 1000).toBeCloseTo(139.48, 2);   // θv = 55°
expect(effectiveArmor(0.080, 90, 'vertical')).toBeNull();
expect(fromSI(powerToWeight(toSI(700, 'hp_metric'), 57000)!, 'hp_t')).toBeCloseTo(12.28, 2);
expect(wingLoading(3148, 16.05)).toBeCloseTo(196.14, 2);                            // Bf 109 G-6
expect(thrustToWeight(2 * 105_700, 20_200)).toBeCloseTo(1.067, 3);
// registry with rows: two engines 300 kW each, 30 t → 20 W/kg
// thrustToWeight registry returns null for propeller-only engines rows
```
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): built-in calculators`.

---

### Task 6: Schema and built-in definitions

**Files:**
- Create: `src/core/db/migrations/001_init.ts`, `src/core/db/migrations/index.ts` (`MIGRATIONS: Migration[]`), `src/core/builtin/choice-lists.ts`, `src/core/builtin/groups.ts`, `src/core/builtin/types/*.ts`, `src/core/builtin/install.ts`
- Test: `tests/unit/core/builtin.test.ts`, `tests/helpers/test-db.ts`

**Interfaces:**
- Produces:
```ts
export type BuiltinChoiceList = { key: string; name: string; allowQuickAdd: boolean; items: { key: string; label: string; color?: string }[] };
export type BuiltinGroup = { key: string; label: string; fields: ColumnDef[] };
export type BuiltinType = { key: string; name: string; namePlural: string; icon: string; category: CardCategory; groups: string[] /* group keys in order */ };
export const BUILTIN_CHOICE_LISTS: BuiltinChoiceList[];
export const BUILTIN_GROUPS: BuiltinGroup[];
export const BUILTIN_TYPES: BuiltinType[];
export function installBuiltins(db: SqlDriver, ids: IdGen, clock: Clock): Promise<void>; // idempotent upsert by key
// tests/helpers/test-db.ts
export async function makeTestDb(): Promise<SqlDriver>;   // :memory:, migrated, builtins installed
```
- Schema (001): tables from §7.1 plus
  `card(id, card_type_id REFERENCES card_type, name TEXT NOT NULL, name_fold TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', cover_media_id TEXT, is_sample INTEGER NOT NULL DEFAULT 0, created_at, updated_at, deleted_at)`,
  `card_ref(card_id REFERENCES card, field_path TEXT, target_card_id TEXT, PRIMARY KEY(card_id, field_path, target_card_id))`,
  `setting(key TEXT PRIMARY KEY, value TEXT, updated_at)`. `choice_item` gets `is_sample`, `card_type_group` gets standard columns. Indexes: `card(card_type_id)`, `card(name_fold)`, `card_ref(target_card_id)`, unique `card_type(key)`, `field_group(key)`, `choice_list(key)`, `(choice_list_id, key)`, `(field_group_id, key)`.
- Content: exactly §7.6, keys = snake_case of the label unless pinned below. Type keys: `tank`, `aircraft`, `gun`, `engine`, `conflict`. Group keys: `identity`, `origin`, `service`, `history`, `track_record`, `assessment`, `tank_offense`, `tank_defense`, `tank_mobility`, `tank_crew_dims`, `aircraft_offense`, `aircraft_defense`, `aircraft_performance`, `aircraft_crew_dims_weights`, `gun_ballistics`, `engine_specs`, `conflict_details`. Pinned field keys (used by calculators, E2E and later phases):
  - identity: `alt_names`, `nickname` · origin: `nations`, `manufacturers`, `designers`, `family`, `role` (`listByType: 'roles'` → list `roles_<typeKey>`), `eras`
  - service: `design_start`, `first_prototype`, `service_entry`, `retirement`, `service_status`, `number_built`, `operators` (cols `nation`, `from`, `to`, `notes`)
  - history: `history` · track_record: `engagements` (cols `conflict`, `date_from`, `date_to`, `place`, `outcome`, `notes`), `assessment`
  - assessment: `strengths`, `weaknesses`, `rating` (number, quantity `count`, min 0, precision 1), `personal_notes`
  - tank: `main_guns` (cols `gun`, `mount`, `rounds`), `secondary_weapons` (cols `gun`, `count`, `mount`, `rounds`), `ammo_stowage`, `fire_control`, `stabilization`, `armor` (cols `zone`, `thickness`, `angle`, `angle_ref`, `effective` computed `effectiveArmor` {thickness:'thickness', angle:'angle', angleRef:'angle_ref'}, `rhae_ke`, `rhae_ce`, `notes`), `armor_types`, `active_protection`, `smoke`, `nbc`, `engines` (cols `engine`, `count`, `power_each`), `combat_weight`, `power_to_weight` (computed `powerToWeight` {engines:'engines', mass:'combat_weight'}), `speed_road`, `speed_offroad`, `range_road`, `range_offroad`, `suspension`, `ground_pressure`, `transmission`, `crew`, `length_hull`, `length_gun`, `width`, `height`
  - aircraft: `guns` (cols `gun`, `count`, `location`, `rounds`), `ordnance` (cols `category`, `name`, `mass_each`, `count`, `notes`), `max_payload`, `hardpoints`, `defensive_guns` (cols `gun`, `count`, `position`, `rounds`), `armor_notes`, `armor_mass`, `self_sealing`, `countermeasures`, `ecm`, `stealth`, `engines` (cols `engine`, `count`, `power_each`, `thrust_dry_each`, `thrust_ab_each`), `max_speed`, `max_speed_alt`, `ceiling`, `range`, `ferry_range`, `combat_radius`, `climb_rate`, `wing_loading` (computed {mass:'loaded_weight', wingArea:'wing_area'}), `thrust_to_weight` (computed {engines:'engines', mass:'loaded_weight'}), `power_to_weight` (computed {engines:'engines', mass:'loaded_weight'}), `crew`, `length`, `wingspan`, `height`, `wing_area`, `empty_weight`, `loaded_weight`, `mtow`
  - gun: `caliber`, `barrel_calibers`, `barrel_length`, `gun_type`, `rate_of_fire`, `ammunition` (cols `name`, `ammo_type`, `projectile_mass`, `muzzle_velocity`, `penetration` (rows: `distance`, `plate_angle`, `penetration`, `notes`), `notes`)
  - engine: `engine_type`, `configuration`, `displacement`, `power`, `thrust_dry`, `thrust_ab`, `dry_weight`, `cooling`
  - conflict: `kind`, `part_of` (→ conflict), `start`, `end`, `place`, `belligerents` (cols `side`, `nations`), `outcome_summary`, `timeline_band`
  - Reference columns: `gun` → `['gun']`, `engine` → `['engine']`, `conflict`/`part_of` → `['conflict']`, all `quickCreate: true`.
  - Field `engines` exists in two groups with the same key; field keys are unique per type, not globally (field_def unique on `(field_group_id, key)`).
- Display units (metric): armor/caliber `mm`; dimensions `m`; ranges `km`; masses `kg` except `combat_weight` `t`; speeds `km_h`; power `hp_metric`; thrust `kN`; pressure `kg_cm2`; climb `m_s`; altitude/ceiling `m`; wing area `m2`; displacement `L`; computed P/W `hp_t`, wing loading `kg_m2`, T/W `count` precision 2. Imperial counterparts per §7.3.
- Precision: effective armor 2, power-to-weight 2, wing loading 1, thrust-to-weight 2; other numbers default to the fewest decimals that show the entered value.
- Nations list, at least: Germany, Nazi Germany (as "Germany (1933–45)"), Soviet Union, Russia, United States, United Kingdom, France, Italy, Japan, China, Israel, Sweden, Czechoslovakia, Poland, Hungary, Finland, Canada, Australia, India, South Korea, Ukraine; `key` = lowercase ISO-like code (`de`, `de_1933`, `su`, `ru`, `us`, `gb`, …). Roles: tank (`light`, `medium`, `heavy`, `mbt`, `tank_destroyer`, `spg`, `assault_gun`, `ifv`, `apc`, `tankette`, `super_heavy`); aircraft (`fighter`, `heavy_fighter`, `bomber`, `dive_bomber`, `torpedo_bomber`, `attack`, `interceptor`, `recon`, `transport`, `trainer`, `multirole`, `night_fighter`, `maritime_patrol`, `awacs`, `tanker`); gun/engine/conflict roles lists exist but empty.

- [ ] **Step 1: Write failing tests**
  - all five types install; `tank` groups in order `identity, origin, service, history, track_record, assessment, tank_offense, tank_defense, tank_mobility, tank_crew_dims`.
  - field keys unique within each type; every `choice` field's list (or `roles_<type>`) exists; every `reference` target type exists; every computed input key resolves to a field in the same type (or column in the same row config).
  - `installBuiltins` twice → same row counts; after `UPDATE field_def SET label='Gun(s)' WHERE key='main_guns'` and reinstall, label stays `Gun(s)`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): schema and built-in card types`.

---

### Task 7: Field values — normalization, references, computed values

**Files:**
- Create: `src/core/fields/normalize.ts`, `src/core/fields/refs.ts`, `src/core/fields/compute.ts`
- Test: `tests/unit/core/fields.test.ts`

**Interfaces:**
- Consumes: Task 4 types, Task 5 `CALCULATORS`.
- Produces:
```ts
export function normalizeValue(def: ColumnDef, value: FieldValue | undefined, ids: IdGen): FieldValue | undefined;
// trims text; drops empty strings/arrays/ranges; rows: assigns missing _id, normalizes cells recursively, drops rows with no cells;
// rejects wrong shapes by throwing FieldValueError(fieldKey, message); computed fields always → undefined (never stored)
export class FieldValueError extends Error { fieldKey: string }
export function findField(type: CardType, key: string): FieldDef | undefined;
export function extractRefs(type: CardType, data: CardData): { fieldPath: string; targetId: string }[];
// paths: 'main_guns.gun', 'engagements.conflict', 'part_of' — row ids not included; deduplicated
export function computeCardValues(type: CardType, data: CardData): Record<string, number | null>;  // top-level computed fields
export function computeRowValue(col: ColumnDef, row: Row, data: CardData): number | null;
```

- [ ] **Step 1: Write failing tests** — `'  Tiger  '` → `{v:'Tiger'}`; `''` → `undefined`; rows `[{gun:{v:'g1'}}, {}]` → one row with generated `_id`; number field given `{v:'75'}` throws `FieldValueError`; invalid FuzzyDate throws; `extractRefs` on Tiger data with two main_guns rows and one engines row returns `main_guns.gun` ×2 targets and `engines.engine`; `computeCardValues` for tank with engines `[{power_each: 514_850, count:1}]` and `combat_weight 57000` gives `power_to_weight ≈ 9.032`; `computeRowValue` for armor row `{thickness:.1, angle:8}` ≈ `0.10098`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): field value normalization, reference extraction, computed values`.

---

### Task 8: Repositories

**Files:**
- Create: `src/core/repo/card-type-repo.ts`, `src/core/repo/choice-repo.ts`, `src/core/repo/card-repo.ts`, `src/core/repo/index.ts`; modify `tests/helpers/test-db.ts`
- Test: `tests/unit/repo/card-type-repo.test.ts`, `tests/unit/repo/choice-repo.test.ts`, `tests/unit/repo/card-repo.test.ts`

**Interfaces:**
- Produces:
```ts
export type RefLink = { cardId: string; cardName: string; cardTypeKey: string; fieldPath: string; fieldLabel: string;
                        targetId: string; targetName: string; targetTypeKey: string; targetDeleted: boolean };
export interface Repositories { cardTypes: CardTypeRepo; choices: ChoiceRepo; cards: CardRepo }
export function createRepositories(db: SqlDriver, opts?: { ids?: IdGen; clock?: Clock }): Repositories;
class CardTypeRepo { list(): Promise<CardTypeSummary[]>; get(key: string): Promise<CardType> /* throws if unknown; cached, invalidate() */; invalidate(): void }
class ChoiceRepo {
  items(listKey: string): Promise<ChoiceItem[]>;
  listKeyFor(def: ColumnDef, typeKey: string): string;            // resolves listByType → `roles_<typeKey>`
  quickAdd(listKey: string, label: string): Promise<ChoiceItem>;    // folded-label match reuses existing item; throws if list disallows
}
class CardRepo {
  create(input: { typeKey: string; name?: string; data?: CardData; isSample?: boolean }): Promise<Card>;
  get(id: string, opts?: { includeDeleted?: boolean }): Promise<Card | null>;
  list(opts?: { typeKeys?: string[]; category?: CardCategory; nameQuery?: string; includeDeleted?: boolean; limit?: number }): Promise<CardSummary[]>; // order by name_fold
  rename(id: string, name: string): Promise<Card>;
  setField(id: string, fieldKey: string, value: FieldValue | undefined): Promise<Card>;
  softDelete(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  outgoingRefs(id: string): Promise<RefLink[]>;
  backlinks(id: string): Promise<RefLink[]>;                        // excludes deleted referrers
}
// test-db.ts
export async function makeTestRepos(opts?: { clock?: Clock }): Promise<{ db: SqlDriver; repos: Repositories }>;
```
- `create`/`rename`/`setField` run in one transaction: normalize via Task 7, write `data` JSON, `name_fold = foldText(name)`, bump `updated_at`, rewrite this card's `card_ref` rows from `extractRefs`. Empty name → `Untitled <type name>`. `fieldLabel` for row paths = `"<field label> › <column label>"`.

- [ ] **Step 1: Write failing tests**
  - create with no name → `Untitled Tank`; `createdAt === updatedAt`; later `setField` with a clock advanced 1 s changes only `updatedAt`.
  - `setField('nickname', {v:'Tiger'})` persists; `setField(key, undefined)` removes the key; unknown key throws; computed key throws.
  - list `nameQuery: 'ис'` finds "ИС-2"; `'skoda'` finds "Škoda LT vz. 38"; deleted cards excluded unless `includeDeleted`.
  - Tiger with `main_guns[0].gun = kwk36.id` → `kwk36` backlinks contain Tiger with `fieldLabel 'Main guns › Gun'`; removing the row removes the backlink.
  - soft-delete `kwk36` → Tiger `outgoingRefs` shows it with `targetDeleted: true`; `restore` → `false`.
  - `quickAdd('manufacturers','Henschel')` then `quickAdd('manufacturers',' henschel')` → same id; `items` has one entry.
  - `listKeyFor(roleDef, 'aircraft')` → `roles_aircraft`.
  - transaction failure (simulate invalid value) leaves `data`, `updated_at` and `card_ref` unchanged.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): card, card type and choice repositories`.

---

### Task 9: Snapshots and bootstrap

**Files:**
- Create: `src/core/snapshot.ts`, `src/core/bootstrap.ts`, `src/platform/node/node-fs.ts`, `src/platform/tauri/platform.ts`
- Test: `tests/unit/core/snapshot.test.ts`, `tests/unit/core/bootstrap.test.ts`

**Interfaces:**
- Produces:
```ts
export interface FileSystem { listDir(path: string): Promise<string[]>; remove(path: string): Promise<void>; mkdirp(path: string): Promise<void>; join(...parts: string[]): string }
export function planSnapshot(existing: string[], now: Date, keep?: number /* 7 */): { create: string | null; remove: string[] };
// names 'armory-YYYY-MM-DD.db' (UTC date); create when no file for today and newest is >24h old or none; remove oldest beyond keep (after create); ignores other files
export function runSnapshot(db: SqlDriver, fs: FileSystem, snapshotsDir: string, now: Date, opts?: { force?: string /* name suffix e.g. 'pre-migration-v2' */ }): Promise<void>;
export type Platform = { db: SqlDriver; fs: FileSystem; libraryDir: string };
export function bootstrap(platform: Platform, now?: Date): Promise<Repositories>;
// mkdirp media/ + snapshots/; runMigrations with beforeMigrate = forced snapshot when from > 0; installBuiltins; daily runSnapshot
export function createTauriPlatform(): Promise<Platform>;   // library_dir → db_open(<dir>/armory.db)
```

- [ ] **Step 1: Write failing tests** — `planSnapshot([], 2026-12-02)` creates `armory-2026-12-02.db`; with today's file present → `create: null`; with 7 old files → create today + remove oldest; unrelated file names untouched. `bootstrap` with `NodeSqlDriver` on a temp dir + `NodeFileSystem`: returns repos that can create a card; creates `snapshots/armory-<today>.db`; a second bootstrap the same day adds no snapshot; a DB at `user_version` 1 with a fake migration 2 gets a `pre-migration-v2` snapshot.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(core): bootstrap and daily database snapshots`.

---

### Task 10: UI shell — providers, sidebar card list, new card dialog

**Files:**
- Create: `src/ui/repo-context.tsx`, `src/ui/queries.ts`, `src/ui/pending-saves.ts`, `src/ui/router.tsx`, `src/ui/shell/Sidebar.tsx`, `src/ui/shell/NewCardDialog.tsx`, `src/ui/styles.css`; modify `src/ui/App.tsx`, `src/main.tsx`
- Test: `tests/unit/ui/shell.test.tsx`

**Interfaces:**
- Consumes: `Repositories`, `bootstrap`, `createTauriPlatform`.
- Produces:
```ts
export function RepoProvider(props: { repos: Repositories; children: ReactNode }): JSX.Element;
export function useRepos(): Repositories;
export function useCardTypes(): UseQueryResult<CardTypeSummary[]>;
export function useCardType(key: string | undefined): UseQueryResult<CardType>;
export function useCards(opts: { nameQuery?: string; category?: CardCategory }): UseQueryResult<CardSummary[]>;
export function useCard(id: string): UseQueryResult<Card | null>;
export function useSetField(cardId: string): UseMutationResult<Card, Error, { key: string; value: FieldValue | undefined }>;
export function useUnitSystem(): UnitSystem;                         // 'metric' in phase 1
export const pendingSaves: { track<T>(p: Promise<T>): Promise<T>; flush(): Promise<void> };
export function App(props: { repos: Repositories }): JSX.Element;    // routes '/' and '/card/:id'
```
- Test ids: `sidebar-search`, `sidebar-card-<id>`, `new-card-button`, `new-card-type-<typeKey>`, `new-card-name`, `new-card-submit`.
- `main.tsx`: `createTauriPlatform()` → `bootstrap()` → render `<App>`; shows a full-screen error message with the error text if bootstrap fails. `beforeunload` → `pendingSaves.flush()`.
- Sidebar lists vehicles first then reference types under a "Reference" heading, each with type icon; search filters via `nameQuery`.

- [ ] **Step 1: Write failing tests** (jsdom, `makeTestRepos`, `MemoryRouter`): sidebar shows created "Tiger I"; typing "tig" in `sidebar-search` keeps it, "spit" hides it; Gun cards appear under "Reference"; new card dialog with type `aircraft` and name "Bf 109 G-6" navigates to `/card/<id>` and the card exists in the repo.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS; `npm run lint` passes (boundary rules).
- [ ] **Step 5: Commit** — `feat(ui): app shell, card list and new card dialog`.

---

### Task 11: Card view and scalar field editors

**Files:**
- Create: `src/ui/card/CardView.tsx`, `src/ui/card/Section.tsx`, `src/ui/fields/FieldEditor.tsx`, `TextField.tsx`, `NumberField.tsx`, `RangeField.tsx`, `DateField.tsx`, `ChoiceField.tsx`, `ReferenceField.tsx`, `ComputedField.tsx`
- Test: `tests/unit/ui/card-view.test.tsx`, `tests/unit/ui/fields.test.tsx`

**Interfaces:**
- Produces:
```ts
export type FieldEditorProps = { def: ColumnDef; value: FieldValue | undefined; onChange(v: FieldValue | undefined): void;
                                 typeKey: string; card: Card; row?: Row; unitSystem: UnitSystem };
export function FieldEditor(props: FieldEditorProps): JSX.Element;   // dispatch on def.kind
export function CardView(): JSX.Element;                            // route /card/:id
```
- Behavior: header with editable name (`card-name`), type label, nation flags/labels; gallery placeholder strip ("Images arrive in a later version"); one `Section` per group (`section-<groupKey>`, collapsible, open state in `localStorage` key `armory.sections.<typeKey>`); "Hide empty fields" toggle (`toggle-hide-empty`). Each field wrapper `field-<key>`; click → edit mode; Enter/blur saves; Esc reverts; typing also schedules a 400 ms debounced save tracked by `pendingSaves`.
- Number: input in display unit, unit label beside it, `~` button toggles approx; parse with `parseNumberInput`; error text `field-error-<key>`; converts with `toSI`. Range: two number inputs. Date: text input parsed by `parseFuzzy` with hint "1942, 1942-08, 1942-08-06, c. 1942". Choice: combobox with type-ahead over `choices.items(listKeyFor(...))`; when allowed, last option "Add “<text>”" calls `quickAdd`; multi shows chips. Reference: combobox over `cards.list({typeKeys: targetTypes, nameQuery})`; option "Create <Type> card “<text>”" when `quickCreate`; shows linked card as a link to `/card/<id>`, with "(deleted)" suffix when deleted. Computed: read-only formatted value, `—` when null, tooltip naming the formula.

- [ ] **Step 1: Write failing tests**
  - number field: type "1,347" in `number_built`, blur → repo value `{v:1347}`; "~1300" → `{v:1300, approx:true}`; "abc" → `field-error-number_built` visible, repo unchanged; `combat_weight` "57" (t) → stored `57000`.
  - date field "c. 1942" → `{v:{y:1942, approx:true}}`, displays "c. 1942".
  - choice: quick-add "Henschel" in `manufacturers` → value holds new item id and item exists.
  - reference: in a `main_guns` row's `gun` cell, "Create Gun card “8.8 cm KwK 36”" creates the gun and links it.
  - Esc after typing restores the previous display and does not save.
  - section collapse state survives remount.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): card view and scalar field editors`.

---

### Task 12: Rows editor and rich text editor

**Files:**
- Create: `src/ui/fields/RowsField.tsx`, `src/ui/fields/RichTextField.tsx`, `src/ui/fields/mention.ts`
- Test: `tests/unit/ui/rows-field.test.tsx`, `tests/unit/ui/rich-text.test.tsx`

**Interfaces:**
- Consumes: `FieldEditor`, `FieldEditorProps` (Task 11).
- Behavior: rows render as a table of scalar columns (`rows-<key>`, row `row-<key>-<index>`); nested `rows` columns render as "N entries ▸" which expands an indented sub-table beneath the row; computed columns via `computeRowValue`; buttons `add-row-<key>`, `remove-row-<key>-<index>`, drag handle or ↑/↓ buttons to reorder. A cell edit commits the whole rows value through `onChange`.
- Rich text: TipTap 3 with StarterKit (headings 2–4, lists, bold/italic, link), Table extensions, Mention configured with `char: '@'`, suggestions from `cards.list({nameQuery, limit: 8})`, node renders as a link to `/card/<id>` showing the current card name. Stored value: `{v: <TipTap JSON>}`; empty doc → `undefined`. Toolbar: H2, H3, bullet, numbered, table, link.

- [ ] **Step 1: Write failing tests** — add two `armor` rows (thickness 100 mm angle 8°; 80 mm, 9°) → effective column shows "100.98 mm" and "81.01 mm"; remove first row → one row left with its `_id` intact; gun `ammunition` row → expand → add `penetration` row (100 m, 30°, 120 mm) → stored value satisfies `data.ammunition.v[0].penetration.v[0].distance.v === 100`; rich text: typing "Heavy" saves a doc containing text "Heavy"; mention node with card id `x` renders a link to `/card/x`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): rows and rich text editors`.

---

### Task 13: Linked cards panel and delete with undo

**Files:**
- Create: `src/ui/card/LinkedPanel.tsx`, `src/ui/card/UndoToast.tsx`; modify `src/ui/card/CardView.tsx`
- Test: `tests/unit/ui/linked-panel.test.tsx`

**Interfaces:**
- Consumes: `cards.outgoingRefs`, `cards.backlinks`, `cards.softDelete`, `cards.restore`.
- Behavior: right panel `linked-panel` with "Links" grouped by `fieldLabel` and "Linked from" grouped as "<referrer type plural> via <field label>" (e.g. "Tanks via Main guns › Gun"). Friendlier inverse labels like "Mounted on" come with relations in phase 3. Deleted targets shown struck through with "(deleted)". Card header menu → `delete-card` → card soft-deleted, navigate to `/`, toast `undo-toast` for 8 s with `undo-delete` → restore and navigate back.

- [ ] **Step 1: Write failing tests** — Tiger linking KwK 36: Tiger panel lists "8.8 cm KwK 36" under "Main guns › Gun"; KwK 36 panel lists "Tiger I" under "Linked from"; delete KwK 36 → Tiger panel shows "8.8 cm KwK 36 (deleted)"; undo → no "(deleted)"; deleted card disappears from sidebar and returns on undo.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): linked cards panel and undoable delete`.

---

### Task 14: End-to-end harness and Phase 1 acceptance

**Files:**
- Create: `playwright.config.ts` (single worker, timeout 120 s), `tests/e2e/app.ts`, `tests/e2e/phase1.spec.ts`

**Interfaces:**
- Produces:
```ts
export type AppHandle = { page: Page; libraryDir: string; restart(): Promise<AppHandle>; close(): Promise<void> };
export function launchApp(opts?: { libraryDir?: string }): Promise<AppHandle>;
// spawns src-tauri/target/debug/armory-codex.exe with ARMORY_LIBRARY_DIR and
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<free port>;
// polls http://127.0.0.1:<port>/json/version, chromium.connectOverCDP, picks the app page;
// restart(): close() then launchApp({ libraryDir }) ; close(): browser.close() + kill process tree (taskkill /T /F)
```
- `test:e2e` script runs `npm run app:build` first (globalSetup) unless `E2E_SKIP_BUILD=1`.

- [ ] **Step 1: Write the specs**
  - `creates a card and reopens it after restart`: new Tank "Tiger I", set nickname "Tiger", restart, open from sidebar, nickname is "Tiger".
  - `last edit survives immediate restart`: type nickname "Tiger" and immediately `restart()` without blurring → value persisted (Review Focus 2).
  - `Phase 1 acceptance: full Tiger I and Bf 109 G-6`: through the UI, fill every group of each card with real values — Tiger I: nations Germany (1933–45), manufacturer Henschel (quick-add), designer Erwin Aders (quick-add), family Tiger (quick-add), role heavy, eras WW2, design start 1937, first prototype 1942-04-20, service entry 1942-08, retirement 1945, status Retired, number built 1,347, operator Germany 1942–1945, history paragraph with an `@`Bf 109 G-6 mention, engagement Battle of Kursk (quick-create Conflict) 1943-07-05..1943-07-16 outcome Mixed, strengths/weaknesses, rating 8; main gun 8.8 cm KwK 36 (quick-create; on its card caliber 88 mm, 56 calibers, one ammo row PzGr. 39 APCBC 10.2 kg 773 m/s with penetration rows 100 m/30°/120 mm and 1000 m/30°/100 mm), rounds 92; secondary MG 34 ×2; stabilization None; armor rows hull upper front 100 mm 8°, turret front 100 mm 8°, hull side 80 mm 0°, roof 25 mm 90° horizontal; armor types RHA, face-hardened; engine Maybach HL230 P45 (quick-create) 700 hp; combat weight 57 t; speeds 45/20 km/h; ranges 195/110 km; suspension torsion bar (quick-add); ground pressure 1.04 kg/cm²; crew 5; length hull 6.316 m, with gun 8.45 m, width 3.56 m, height 3.0 m. Bf 109 G-6: nations Germany (1933–45), manufacturer Messerschmitt, designer Willy Messerschmitt, family Bf 109, role fighter, service entry 1943-02, number built c. 12,000, guns MG 151/20 ×1 (150 rounds) and MG 131 ×2 (300 rounds), ordnance Bomb SC 250 ×1, engine DB 605 A 1,475 hp, max speed 630 km/h at 6,600 m, ceiling 12,000 m, range 850 km, climb 17 m/s, crew 1, length 9.02 m, wingspan 9.92 m, height 2.6 m, wing area 16.05 m², empty 2,247 kg, loaded 3,148 kg, MTOW 3,400 kg. Then `restart()`, reopen both, assert every entered value is displayed, Tiger's power-to-weight shows "12.28 hp/t", upper-hull effective "100.98 mm", Bf 109 wing loading "196.1 kg/m²", the KwK 36 card lists Tiger I under "Linked from", and the mention links to the Bf 109.
- [ ] **Step 2: Run** `npm run test:e2e` — first run FAILS only where the harness/test ids are wrong; fix the harness or ids (not the assertions).
- [ ] **Step 3: Run** — all three specs PASS.
- [ ] **Step 4: Commit** — `test(e2e): Playwright harness over WebView2 and Phase 1 acceptance`.

---

### Task 15: Sync plan, changelog, README, final verification

**Files:**
- Create: `docs/sync-plan.md`, `CHANGELOG.md`, `README.md`

- [ ] **Step 1:** `docs/sync-plan.md` — describe: UUIDv7 ids, per-record `updated_at` + soft deletes as tombstones; a `change_log` table (record table, id, op, hybrid logical clock, device id) appended by repositories; push/pull protocol against a Node server reusing `src/core` with `NodeSqlDriver`/Postgres driver; conflict rule last-writer-wins per field inside `card.data` (field-level merge of the JSON document, row-level merge by `_id` for rows fields); media synced by content hash (upload missing hashes only); index tables (`card_ref`, `card_index`, `card_fts`) never synced, rebuilt locally; mobile via Tauri mobile reusing the Rust bridge; what must not change in the schema to keep this possible.
- [ ] **Step 2:** `CHANGELOG.md` (Keep a Changelog format) with `## [0.1.0] - Phase 1 — Foundations` listing user-visible features. `README.md`: what it is, prerequisites, `npm install`, `npm run tauri dev`, test commands, library folder location and `ARMORY_LIBRARY_DIR`.
- [ ] **Step 3: Verify** — `npm run typecheck && npm run lint && npm test && cargo test --manifest-path src-tauri/Cargo.toml && npm run test:e2e` all exit 0.
- [ ] **Step 4: Commit** — `docs: sync plan, changelog and README for Phase 1`; tag `v0.1.0-phase1`.
