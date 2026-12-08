# Phase 6, Round A — Comparison, units and theme — Design

Date: 2026-12-08
Status: draft, awaiting approval
Parent design: `2026-12-02-armory-codex-design.md` (§2 goals, §7.3 units, §8 UI, §10 phase 6)

Phase 6 is split into four rounds, each with its own design, plan, review and
CHANGELOG entry; one `v0.6.0-phase6` tag after Round D (owner agreed 2026-12-08):
A comparison, units, theme · B custom types/fields/choice lists · C Wikipedia/
Wikidata import · D backup archive, Trash, library relocation, Windows
packaging, Phase 5 deferred minors.

## 1. Intent

The owner wants to put 2–4 cards next to each other and read off **which one is
better on each spec**, with **armor and gun side by side** as the centrepiece
(owner's words). The same round adds the metric/imperial switch the field system
was built for, and a dark/light theme.

## 2. Goals, non-goals, anti-goals

**Goals**
- Comparison page for 2–4 cards: one column per card, rows grouped by section,
  the better value highlighted per row.
- Armor zones lined up by zone; the main gun's specs and penetration (best round
  per distance) side by side.
- Start a comparison from the library selection or from a card; add/remove
  columns on the page; save named comparisons and reopen them from the sidebar.
- Metric/imperial switch with per-quantity overrides, applied everywhere a value
  is shown or typed.
- Light / Dark / Follow Windows theme.

**Non-goals**
- Printing or exporting a comparison (PNG/PDF/CSV).
- Charts (radar/bar) of compared values.
- "Can gun X penetrate armor Y" match-ups between columns.
- Editing card values from the comparison page (read-only; names link to cards).
- Per-device settings (both settings live in the library DB, owner agreed).

**Anti-goals**
- Hard-coding Tank/Aircraft in comparison logic: rules live in field configs so
  Round B custom types get comparison for free.
- A misleading "winner": never highlight when fewer than two cards have a value,
  and never compare figures that are not like for like (different distances or
  plate angles).
- Losing precision through the unit switch: storage stays SI; switching units
  never rewrites stored values.

## 3. Constraints

All parent-design constraints hold: business logic in `src/core` (no Tauri),
repositories for data access, no SQL in UI, every record with UUID, timestamps
and soft delete, migrations numbered (next: `006`), snapshot before migration.

## 4. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **Core builder over full card data, driven by field-config rules.** Load the compared cards, their types and the cards their compared references point to; a pure function in `src/core/compare` turns them into sections and rows. `better`, row matching and "best of" rules are stored in field configs. | Works for any type, testable in Vitest without UI. Cost: one extra fetch for referenced gun cards. |
| B | Build from `card_index` (flattened filter values). | Fast, but armor rows and nested gun → ammunition → penetration are flattened, so lining up zones and taking the best round per distance becomes awkward SQL. |
| C | Fixed comparison layouts for Tank and Aircraft. | Simplest, but violates the anti-goal of hard-coding types; custom types would get no comparison. |

Owner handed the how to the builder; A chosen.

## 5. Decided by the owner

- The page answers "which one is better per spec", armor and gun side by side.
- Penetration: **best round per distance** — one row per distance showing the
  strongest figure with the round named, e.g. "110 mm · APCBC".
- Distances match exactly (500 m ≠ 500 yd = 457 m); no interpolation.
- Each field carries a "better" direction (higher / lower / none).
- Armor zones matched by zone name; compared on effective thickness, raw
  thickness and angle shown small underneath; a missing zone shows "—".
- The main gun's specs come from its Gun card.
- Any cards can be compared; differing types show shared rows plus each type's
  own rows with "—" for the others.
- Picking: library selection bar "Compare" (2–4 selected), card view "Compare
  with…", × per column and an "Add card" type-ahead on the page, max 4.
- "Hide empty rows" on by default; "Differences only" toggle.
- "Save comparison" with a name; a "Comparisons" list in the sidebar (open,
  rename, delete). A deleted card in a saved comparison shows "Name (deleted)".
- Units in Settings: Metric / Imperial plus per-quantity overrides (power hp/kW,
  speed km/h/mph/kn, thrust kN/kgf, pressure kg/cm²/psi). Applies to cards,
  library, filters, comparison and annotation labels. Numbers are typed in the
  displayed unit and stored SI ("3.9 in" shows as "99.06 mm" in metric).
- Theme: Light / Dark / Follow Windows, default Follow Windows. Graph, timeline
  and viewer get dark versions; annotation colours stay as drawn.
- Both settings are stored in the library DB.

## 6. Comparison

### 6.1 Field-config rules (types as data)

`NumberConfig` and `ComputedConfig` gain `better?: 'higher' | 'lower'` (absent =
no winner). `RowsConfig` gains an optional `compare` rule:

```ts
type RowsCompare =
  | { match: string; value: string; detail?: string[] }      // line rows up by a choice column
  | { follow: string }                                        // first row's reference → compare that card
  | { best: { rows: string; by: string[]; value: string; label: string } }; // best nested value per key
```

- `match`: one comparison row per distinct value of the `match` column (a choice
  column), labelled with the choice label; the cell shows `value` (a number or
  computed column) and, small underneath, the `detail` columns. Winner by the
  `value` column's `better`. If a card has two rows with the same match value,
  the first one (by row order) is used.
- `follow`: the field's first row's reference column (`follow` = column key) is
  the compared card for that column: a row shows its name (linked), then the
  referenced cards' fields (§6.2) as a sub-section labelled with the field label
  ("Main guns"). Only the first row is followed (the main gun). Only the
  referenced type's **own** groups are shown — groups the comparing card's type
  does not also have — so a Gun shows Ballistics but not its Identity, Origin,
  Service, History or Assessment (no repeat of nation, dates or the owner's
  rating of the gun) — builder's call.
- `best`: over all rows of this field, each nested row in `rows` is keyed by the
  `by` columns; per key the highest `value` wins (direction from the value
  column's `better`), and the row is shown as "<value> · <label of row's
  `label` column>". Key labels: "Penetration at 500 m" and, when a plate angle
  is set, "Penetration at 500 m, 30°". Rows missing the `value` or the first `by`
  column are ignored. Keys compare stored SI values rounded to 0.01 (m, °), so
  500 yd entered twice always lands on the same key. Labels use the current
  display unit ("Penetration at 500 yd" in imperial, "at 457.2 m" in metric).

Built-in assignments (installed by code, so existing libraries pick them up via
`installBuiltins`):

| type / group | `better: 'higher'` | `better: 'lower'` | rows rules |
|---|---|---|---|
| shared | rating | — | — |
| tank | ammo_stowage, power_to_weight, speed_road, speed_offroad, range_road, range_offroad; armor: thickness, effective, rhae_ke, rhae_ce | ground_pressure | `armor`: match `zone`, value `effective`, detail `thickness`, `angle`; `main_guns`: follow `gun` |
| aircraft | max_payload, hardpoints, max_speed, ceiling, range, ferry_range, combat_radius, climb_rate, thrust_to_weight, power_to_weight | wing_loading | — |
| gun | caliber, barrel_calibers, rate_of_fire; ammunition: muzzle_velocity, penetration.penetration | — | `ammunition`: best `{ rows: 'penetration', by: ['distance', 'plate_angle'], value: 'penetration', label: 'ammo_type' }` |
| engine | power, thrust_dry, thrust_ab | — | — |

No winner (builder's call, owner may override in Round B's field editor):
weights, dimensions, crew, number built, dates, angles, displacement, armor mass.

`installBuiltins` rewrites built-in field configs from code on every start, so
an owner's change to `better` or a compare rule would be reverted. Round A
installs these rules from code only; Round B (field editor) extends the
existing "owner changes to built-in fields are preserved" rule to `better` and
`compare`, together with its own storage for owner edits — builder's call, no
migration for it in Round A.

### 6.2 What becomes a row

`buildComparison(cards, typesById, related, prefs) → ComparisonModel` in
`src/core/compare/`. `related` maps referenced card ids to cards (and their
types) for `follow` rules.

- Sections: the union of field groups across the compared cards' types, in the
  first card's group order, then groups only later cards have, in their order.
  Hidden fields are skipped.
- Per field kind:
  - number, computed: formatted value (with "~" when approximate); winner by
    `better`. Computed values are calculated from card data as on the card.
  - range: "a–b" text, no winner.
  - date: formatted fuzzy date, no winner.
  - choice, text, multi-text: labels / text joined with ", ", no winner.
  - reference: linked card name(s), no winner.
  - rows with a rule: per §6.1.
  - rows without a rule (operators, engagements, ordnance, secondary weapons,
    aircraft guns, engines): a compact list of each row's first named cell
    (reference name, choice label or text) with its count column when present
    ("2 × MG 131, 1 × MG 151/20"), at most 3 then "+N more"; no winner.
  - rich text (history, assessment, personal notes): left out.
- Winner rule: among cells with a numeric value, the best by direction; ties are
  all highlighted (equal within 1e-9 relative); no highlight when fewer than two
  cards have a value. Comparison is on stored SI values, so the unit setting
  never changes a winner.
- "Hide empty rows": drops rows where no card has a value. "Differences only":
  drops rows where every card's displayed text is the same (rows with one value
  are kept). Both are view options, remembered on the device (localStorage).
- A row's cell for a card whose type lacks the field shows "—" (same as empty).

### 6.3 Page and navigation

- Routes: `#/compare?cards=<id>,<id>` (unsaved) and `#/compare/<comparisonId>`
  (saved).
- Header: one column per card — cover thumbnail, linked name, type and nation;
  × removes it. Up to 4 columns; while fewer than 4, an "Add card" column with a
  card type-ahead (reuses the existing card search combo). With one card left the
  page shows "Add a card to compare."
- Layout: a sticky label column on the left and sticky card headers; sections
  are collapsible like the card view. Winners get a highlighted cell and an
  accessible marker (`aria-label="Best"`), not colour alone.
- Library selection bar: "Compare" enabled with 2–4 cards selected; with more it
  is disabled with the hint "Pick up to 4 cards to compare".
- Card view header: "Compare with…" opens `#/compare?cards=<id>` with the Add
  box focused.
- "Save comparison" (unsaved page) asks for a name, creates it and moves to the
  saved route. On a saved page, adding/removing a card saves immediately (like
  collections); rename and delete are in the page header and the sidebar item's
  menu. Delete is a soft delete with the same confirmation flow collections use
  (`ViewActions`).
- Sidebar: a "Comparisons" section under smart collections, listing saved
  comparisons by name.
- A deleted card in a saved comparison keeps its column, greyed, named
  "Tiger I (deleted)", values still shown; × removes it.

### 6.4 Storage

Migration `006_comparison_settings`:

```
comparison  id, name, card_ids JSON (ordered), created_at, updated_at, deleted_at
setting     id, key UNIQUE, value JSON, created_at, updated_at, deleted_at
```

`ComparisonRepo`: `list()`, `get(id)`, `create(name, cardIds)`,
`setCards(id, cardIds)`, `rename(id, name)`, `remove(id)`, `restore(id)`.
`cardIds` length 1–4 enforced by the repo; names trimmed, non-empty.
`get` returns the card ids; the UI loads cards with `includeDeleted`.

## 7. Units

- `UnitPrefs = { system: 'metric' | 'imperial'; overrides: Partial<Record<Quantity, string>> }`.
- `displayUnit(cfg, prefs)` in `src/core/units`: the override for
  `cfg.quantity` if set, else `cfg.unit[prefs.system]`. Overrides offered:
  power (hp metric, hp mechanical, kW), speed (km/h, mph, kn), force (kN, kgf,
  lbf), pressure (kg/cm², kPa, psi). Length, mass and the rest follow the system
  (they are per-field: mm vs m). Power-to-weight follows the power override
  (adds unit `kW_t`, "kW/t") — builder's call.
- Quantities fixed so overrides hit only what they should (today every m/s
  field is quantity `speed`, and imperial maps m/s to ft/min):
  - `speed` = vehicle speeds only (km/h fields; imperial mph).
  - `climb_rate` = aircraft climb rate (m/s; imperial ft/min), as the parent
    design §7.3 already says.
  - new `velocity` = muzzle velocity (m/s; imperial ft/s, new unit `ft_s`).
  - Penetration distance gets imperial unit **yards** (new unit `yd`); the DSL
    gains a per-field imperial override so this one length field uses yd while
    other metre fields keep ft.
  These are config changes to built-in fields, reaching existing libraries
  through `installBuiltins`; stored values are SI and do not change.
- Filter widgets that hard-code a unit (`FilterBar`, `FilterEditor`) switch to
  `displayUnit` too.
- Every current caller of `cfg.unit[unitSystem]` switches to `displayUnit`
  (card fields and computed values, library table and grid, filter bar and
  number pickers, annotation linked labels, comparison). Typing parses in the
  displayed unit and stores SI, as today.
- `useUnitSystem()` becomes `useUnitPrefs()`, read from the settings repo via
  TanStack Query; changing a setting invalidates it so everything re-renders.
- Settings page: "Units" section — Metric / Imperial radio, then one select per
  overridable quantity with "Follow metric/imperial" as the first option.

## 8. Theme

- `setting` key `theme`: `'light' | 'dark' | 'system'`, default `'system'`.
- Applied as `data-theme="light|dark"` on `<html>`; "system" follows
  `matchMedia('(prefers-color-scheme: dark)')` and updates live.
- All colours become tokens on `:root`; the ~30 hard-coded colours in
  `styles.css` (and any inline colours in components) are folded into tokens
  first; `[data-theme="dark"]` redefines the tokens and sets
  `color-scheme: dark`. The olive/primer "data plate" identity carries over as a
  dark gunmetal palette (builder designs it; contrast WCAG AA for text).
- Graph (React Flow `colorMode`), timeline SVG, annotation editor chrome,
  viewer, popovers and TipTap content follow the tokens. Annotation shape colours
  and choice-item/tag colours are user data and stay as stored.
- No flash on start: the last applied theme is mirrored to localStorage and
  applied by a tiny inline script in `index.html` before React loads; the DB
  setting stays the source of truth and corrects it once loaded.
- Settings page: "Appearance" section — Light / Dark / Follow Windows.

## 9. Testing

- Unit (core): `buildComparison` — sections and type union; winner rules
  (higher, lower, ties, single value → none, approx values); armor matched by
  zone with missing zones; first-row `follow` to the gun card; best round per
  distance and plate angle with labels; rows-without-rule summaries; hide-empty
  and differences-only. `displayUnit` overrides; `ComparisonRepo` and settings
  repo (validation, soft delete, restore); migration 006 on empty and upgraded
  DBs.
- Unit (UI): comparison page from the selection bar and from a card; add and
  remove columns; save, rename, delete; deleted card column; settings
  page switching units changes displayed values and typed input; theme switch
  sets `data-theme`.
- E2E acceptance: create Tiger I and T-34 (1941) with hull upper front and
  turret front armor and their gun cards with APCBC/APBC penetration at 500 m and
  1000 m; select both in the library, Compare; Tiger wins hull upper front and
  penetration at 500 m; switch to Imperial — armor shows in inches; save as
  "Tiger vs T-34"; switch theme to Dark; restart; the comparison opens from the
  sidebar with the same winners, units are still imperial and the theme is dark.

## 10. Builder's calls (owner may override)

- Rows without a compare rule show a compact summary, no winner.
- Rich-text fields are left out of comparisons.
- Plate angle is part of the penetration key, so 500 m at 0° and 500 m at 30°
  are separate rows (same reasoning as metres vs yards).
- Only the first main-gun row is followed; aircraft guns are summarised, not
  followed.
- No-winner list in §6.1 (weights, dimensions, crew, number built, …).
- View options (hide empty, differences only) remembered per device, not saved
  with the comparison.
- `setting` rows carry the standard id/timestamp/soft-delete columns for
  consistency and future sync.
- Power-to-weight follows the power override (kW/t).
- A followed gun shows only its own groups (Ballistics), not the shared ones.
- Penetration distances show in yards in imperial; keys round to 0.01 m.
- Speed override covers vehicle speeds only; climb rate and muzzle velocity get
  their own quantities (ft/min and ft/s in imperial).
- Owner edits to `better`/compare rules are preserved starting in Round B.

## 11. Left to the builder

Component structure, exact dark palette values, comparison table styling and
sticky behaviour, TanStack Query keys, how settings are cached, E2E harness
mechanics.
