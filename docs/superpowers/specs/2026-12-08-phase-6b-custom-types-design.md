# Phase 6, Round B — Custom types, fields and choice lists — Design

Date: 2026-12-08
Status: draft, awaiting approval
Parent design: `2026-12-02-armory-codex-design.md` (§2 goals, §7.1 type-system tables, §7.2 field
kinds, §7.6 built-in types, §11 "custom fields and custom types editor ships in phase 6")
Previous round: `2026-12-08-phase-6a-comparison-units-theme-design.md`

Phase 6 is split into four rounds with one `v0.6.0-phase6` tag after Round D: A comparison,
units, theme (done) · **B custom types, fields and choice lists** · C Wikipedia/Wikidata import ·
D backup archive, Trash, library relocation, Windows packaging, Phase 5 deferred minors.

## 1. Intent

The parent design's first goal: "Card types and their fields are data. New types (ships,
artillery, helicopters) and custom fields can be added from the app without code changes." The
database has held types, sections, fields and choice lists as data since Phase 1; this round
gives the owner the editors for them, and makes every part of the app treat a type the owner
made exactly like a built-in one. Choice lists get cleaned up in the same place: renaming,
reordering, colours, and **merging** duplicates such as "Henschel" and "Henschel & Sohn".

## 2. Goals, non-goals, anti-goals

**Goals**
- Create, edit and delete card types from **Settings → Card types**.
- Add, rename, reorder, hide and delete fields on any section, built-in sections included;
  add, rename and delete (owner-made) sections.
- A new type can start from an existing type: that type's **own** sections are copied; the
  common sections stay **shared**.
- **Settings → Choice lists**: add, rename, reorder, colour, merge and delete items, with a
  usage count per item; create new lists.
- A new type shows up everywhere a built-in one does: library (by default, if it is a vehicle
  type), new-card dialog, tiles, filters, search, comparison, timeline, lineage, graph.

**Non-goals**
- Formula fields. Computed values stay the four calculators in code (effective armor,
  power-to-weight, wing loading, thrust-to-weight); a type gets them by copying a section that
  has them.
- Editing on the card page itself (approach B below). The card page only links to the editor.
- Deleting built-in types, built-in sections or built-in fields (hiding is enough).
- Changing a field's kind or what it measures once it exists (create a new field instead).
- Exporting/importing type definitions (Round D backup covers the whole library).

**Anti-goals**
- Losing data. Deleting a field never erases values; a merge never happens without showing
  how many cards it changes.
- Surprising changes to other types. Editing a shared section says which types use it.
- Built-in upgrades clobbering the owner's edits, or owner edits blocking built-in upgrades.

## 3. Constraints

- Field and type **keys are immutable** once created (parent §7.1); labels are editable.
  Stored data is keyed by field key, so a rename never rewrites cards.
- Within one type every field key is unique across all its sections (cards store
  `data[fieldKey]` flat). Adding a field to a shared section must not clash with any field of
  any type that uses that section.
- `installBuiltins` runs on every start: it inserts missing built-ins and rewrites built-in
  fields' kind/config, keeps the owner's label, hidden flag and order, and never touches
  records the owner made (parent §7.1, Phase 1). This round must keep that contract.
- Unknown keys in `card.data` (from a deleted field) are preserved, not dropped (parent §7.2).
- Everything works offline; same stack and patterns as earlier phases (repos in `src/core/repo`,
  TanStack Query, test ids on every control).

## 4. Approaches

- **A. Editors in Settings (chosen by the owner).** Settings → Card types lists every type; a
  type page shows its sections on the left and the selected section's fields on the right, a
  form beside the field, and a Preview tab with the card layout. Each card page's menu links to
  "Edit <Type> fields…". Covers types with no cards yet, tables, and restoring deleted fields in
  one place.
- **B. Edit on the card itself.** A "Customize" switch with add/drag/rename in place. Rejected:
  a new type has no card yet, table columns are awkward in place, deleted fields need a home
  anyway, and the card page is the busiest screen.
- **C. Both.** Rejected: two editors that must agree, roughly doubling the round.

## 5. Decided by the owner

- New type from an existing one: **copy** that type's own sections; keep the six common
  sections (Identity, Origin, Service, History, Track record, Assessment) **shared**.
- Removing a choice item cards use: **merge into another item**; clearing is the fallback
  after a warning with the count.
- All proposals in the conversation accepted ("All good"): library shows every vehicle type by
  default; per-type tile figures; deleting a custom type refused while it has cards; the shared
  section warning; built-in fields can be renamed and hidden; deleted fields keep their data and
  can be restored; field kinds as listed in §7.
- Approach **A**.

## 6. Card types

### 6.1 Settings → Card types

A list of all types (icon, name, category, card count, "Built-in" badge), "New type" button.
Opening a type shows the editor:

```
Card types › Helicopter                                   [Fields] [Preview]
Name  Helicopter   Plural  Helicopters   Icon  [▾]   Kind  (•) Vehicle ( ) Reference
┌ Sections ─────────────────┐ ┌ Performance — only on Helicopter ───────────┐
│ Identity        shared ⓘ  │ │ ⠿ Max speed       Number · speed      ✎ 👁 🗑 │
│ Origin          shared ⓘ  │ │ ⠿ Hover ceiling   Number · length     ✎ 👁 🗑 │
│ …                         │ │ + Add field                                 │
│ Performance               │ │ Deleted fields (1) ▸                        │
│ + Add section             │ └─────────────────────────────────────────────┘
└───────────────────────────┘ Tile figures: [Max speed ▾] [Range ▾] [— ▾]
```

- Name, plural, icon and category are editable on every type (built-ins too: the installer
  keeps owner edits of these, as it does for field labels). The **key** is made from the name
  when the type is created (`slug`, made unique, never equal to a built-in key) and never
  changes.
- Icons: a fixed set drawn in the app's line style. The five existing (tank, plane, gun, engine,
  conflict) plus new ones for the brief's examples and common kinds: ship, helicopter,
  artillery, vehicle (wheeled), missile, person, document, generic "box". Builder draws them.
- Category: **Vehicle** (shown in the library by default, has lineage/timeline/comparison like
  Tank) or **Reference** (like Gun, Engine: found through links and search, not listed by
  default).
- Sections can be reordered per type (drag or Alt+arrows). Shared sections show "shared" with a
  tooltip listing the other types; when one is selected the field panel heading reads
  "Origin — also on Tank, Aircraft, Gun, Engine".
- **+ Add section** makes a new section that belongs only to this type (label required).
  Renaming a section changes it on every type that uses it (warned for shared ones).
- On custom types the common sections can be removed from the type (and added back: the
  existing link row is un-deleted, since links stay unique even when soft-deleted); built-in
  types keep their built-in sections but can gain sections of their own. Built-in sections
  cannot be hidden (the card page's "Hide empty fields" already covers unused ones).
- **Deleting an owner-made section** (builder's call, reviewer question): removes it from the
  type with all its fields, after a confirmation with the number of cards holding values. The
  section and its fields are soft-deleted, values stay in `card.data`, and "Deleted sections"
  at the foot of the section list restores it with its fields.

### 6.2 New type

"New type" asks: name, plural (prefilled "+s"), icon, category, and **Start from**: "Blank"
or any existing type.

- Blank: the six common sections attached, nothing else.
- From a type: the six common sections that type uses are attached (shared), and every other
  section of that type is **copied** into a new section owned by the new type: same label, same
  fields with the **same keys**, kinds, configs, help, order and hidden flags. Copied fields are
  not built-in (the installer will not update them). Each copied section records the section it
  was copied from (§9.1).
- A **roles list** `roles_<key>` (quick-add on, empty) is created with the type, because the
  shared Identity/Origin role field reads the type's own list.

### 6.3 Deleting a type

- Built-in types cannot be deleted.
- A custom type with any card (including deleted cards not yet purged) cannot be deleted:
  "Helicopter still has 12 cards. Move or delete them first." (Trash/purge arrive in Round D.)
- An empty custom type is soft-deleted together with its own sections and roles list; shared
  sections are untouched. No undo needed beyond the confirmation (it held no cards).

## 7. Fields

### 7.1 Field list

Per section: drag handle, label, kind summary ("Number · speed", "Choice · Manufacturers",
"Link · Gun", "Table · 4 columns"), edit, hide/show, delete. Hidden fields stay in the list
greyed; they are hidden on cards, in pickers and in the comparison, but their values are kept
and still searchable (as today).

### 7.2 Field form

Opens beside the list for a new or existing field.

| Setting | Notes |
|---|---|
| Label | required; unique within the type (case-insensitive) |
| Kind | new fields only: Text, Long text (rich text), Number, Range, Date, Choice, Link to card, Table |
| Several values | Text, Choice, Link: "allow several" (`multi`) |
| Measures | Number/Range, new fields only: Length, Mass, Power, Thrust (force), Speed, Climb rate, Velocity, Pressure, Area, Volume, Angle, Rate of fire, Count. The metric and imperial display units are preset per quantity (§7.3 table of the parent design) and editable; the owner's unit preferences from Round A apply on top |
| Precision | Number/Range: decimals shown (default per quantity) |
| Better is | Number/Range: Higher / Lower / Neither — drives the comparison winner (Round A §6.1) |
| List | Choice: pick an existing list or "New list…" (named after the field, quick-add on) |
| Links to | Link: one or more card types; "Create a card when the name is new" (`quickCreate`) |
| Columns | Table: a nested column editor with the same form; columns can be any kind except Table (one level of nesting for owner-made tables; built-in two-level tables stay as they are) |
| Help | optional one-line help shown on the card |

- The key is made from the label when the field is created: `c_` + `slug(label)`, made unique
  against every field key of every type that uses the section, **including soft-deleted
  fields** (so a new field never picks up a deleted field's old values). The `c_` prefix is
  invisible to the owner and means a later built-in field can never collide with an owner-made
  one (builder's call, after the reviewer showed the installer would otherwise skip the new
  built-in field). Copied fields keep their original keys (§9.1).
- Saving a label/help/precision/better/display-unit change applies at once and refreshes cards,
  tiles, filters and comparisons.
- Built-in fields: label, hidden and order are editable; help, kind, config and deletion are
  not (the form shows them read-only — the installer rewrites built-in help from code). The
  columns of built-in tables (armor, penetration, engines…) are read-only too: they live inside
  the built-in config. Owner-made tables have fully editable columns.

### 7.3 Deleting and restoring a field

- Owner-made fields can be deleted from their own section after a confirmation that says how
  many cards hold a value: "12 cards have a Hover ceiling. The values are kept and come back if
  you restore the field." The field is soft-deleted; values stay in `card.data`.
- "Deleted fields (n)" under the section lists them with **Restore**.
- A deleted field disappears from cards, pickers, filters, tiles and the comparison. Its index
  and reference rows **stay** and readers filter by live fields (builder's call: removing them
  would let sample-data cleanup hard-delete choice items a restorable field still holds).
  Saved smart-collection conditions on a deleted field are kept; they match nothing until the
  field is restored.
- A table column follows the same rules inside its table.

## 8. Choice lists

### 8.1 Settings → Choice lists

A list of all lists (name, item count, "Built-in" badge, which fields use it). Opening one:

```
Manufacturers                                             [+ Add item]
⠿ ● Henschel            42 cards    ✎  ⇢ Merge…  🗑
⠿ ● Henschel & Sohn      3 cards    ✎  ⇢ Merge…  🗑
⠿ ● Krupp               17 cards    ✎  ⇢ Merge…  🗑
Allow new items while typing on a card  [x]
```

- Add, rename (label only; key never changes), reorder (drag or Alt+arrows), set colour
  (the existing tag colour palette), toggle "allow new items while typing" (quick-add).
- Usage count per item = number of live cards whose value (anywhere, inside tables too) uses
  that item. Clicking the count opens the library filtered to those cards where a filter path
  exists; otherwise it is plain text.
- **New list** (name) for choice fields; lists are also created from the field form.
- Owner-made lists that no field uses can be deleted; built-in lists cannot.
- Roles lists show as "Roles — Tank", "Roles — Helicopter".

### 8.2 Merge

"Merge Henschel & Sohn into…" picks the item to keep from the same list. The confirmation says
"3 cards will change from Henschel & Sohn to Henschel. This can't be undone." On confirm, in one
transaction: every card value using the merged item's key (single and multi choice, top level
and inside table rows, every field that uses the list) is rewritten to the kept key (duplicates
in a multi value collapse), the cards are re-indexed, and the merged item is soft-deleted. The
installer must not bring a merged built-in item back (its row still exists, so the existing
`ON CONFLICT DO NOTHING` already holds — keep it that way).

Also in the same transaction (builder's calls, from the review):
- **Saved filters follow the merge.** Smart-collection conditions that name the merged key are
  rewritten to the kept key; the confirmation counts them too ("…and 1 smart collection").
- **The merged label becomes an alias** of the kept item (`choice_item.meta.aliases`). Typing
  "Henschel & Sohn" on a card afterwards picks Henschel instead of creating a new item; Round C's
  import matches aliases the same way. Aliases are listed under the item and can be removed.

### 8.3 Delete

- An item no card uses: deleted after a plain confirmation.
- An item in use: the dialog offers **Merge into…** (primary) or **Remove from 3 cards** (clears
  the value: a single choice becomes empty, a multi choice loses that item), then soft-deletes.
  Smart-collection conditions lose that key (a condition left with no keys is dropped); the
  confirmation counts them.
- New item keys avoid soft-deleted keys as well (uniqueness covers deleted rows).
- Sample-data cleanup keeps working: deleting samples removes sample items no live non-sample
  card uses.

## 9. A new type in the rest of the app

### 9.1 Copies line up with their originals

Each copied section stores `copied_from` (the original section's key). Wherever the app lines
up sections across types — the **comparison** today — a copy and its original count as one
section: rows are matched by field key, so Helicopter's and Aircraft's "Max speed" share a row
and a winner. Filters and the column picker already work by field path, so the same key on two
types is one filter ("Max speed ≥ 300 km/h" matches both).

### 9.2 Library and new card

- Default type filter: every live type with category Vehicle (replaces the hard-coded
  Tank + Aircraft default).
- Type filter, column picker, new-card dialog, Ctrl+K search and the graph's "add cards" list
  every live type (most already read the type list; the builder checks each).
- Library grid tiles: each type has **Tile figures** — up to three fields (number, range, date,
  choice or a reference's number) picked in the type editor and stored on the type. Built-in
  types ship with today's figures as their defaults (Tank's front armor stays the special
  effective-armor value); an owner choice replaces the default.

### 9.3 Filters, timeline, lineage, comparison

- Built-in filters keyed to built-in fields (caliber, armor, speed, gun) keep working on any
  type that has those field keys (copies do); every other field is reachable through the
  existing generic field filter.
- Timeline and lineage read the shared Service and Origin fields, so any type that keeps those
  sections appears there; nothing type-specific to add.
- Comparison already works from field configs (Round A); with §9.1 copies line up.

### 9.4 Card page

The card page's menu gets **Edit <Type> fields…**, opening the type editor on the section of
the field nearest the top of the screen (builder may simplify to "the type").

## 10. Storage

Migration 007:
- `field_group.copied_from TEXT NULL` (original section key).
- `card_type.tile_fields TEXT NULL` (JSON array of up to three field paths; null = built-in
  default or none).
- No new tables: `card_type`, `field_group`, `card_type_group`, `field_def`, `choice_list`,
  `choice_item` already have keys, labels, order, `is_builtin` and `deleted_at`; `field_def` has
  `hidden`. Aliases go in the existing `choice_item.meta` JSON.
- Every unique key (`card_type.key`, `field_group.key`, `field_def (field_group_id, key)`,
  `card_type_group (card_type_id, field_group_id)`, `choice_list.key`,
  `choice_item (choice_list_id, key)`) also covers soft-deleted rows: re-adding means
  un-deleting, and new keys are made unique against deleted ones.

Installer rules (extend, keep the contract in §3):
- Owner edits of built-in type name/plural/icon/category, section labels and per-type section
  order survive restarts.
- Sections the owner added to a built-in type stay attached.
- A built-in field the owner hid stays hidden; a merged-away built-in choice item stays gone.

Repos: a `TypeEditRepo` (or methods on `CardTypeRepo`) for types/sections/fields, and new
`ChoiceRepo` methods (add, rename, reorder, colour, setQuickAdd, usage, merge, remove,
createList, deleteList). Every change invalidates the `CardTypeRepo` cache and the matching
TanStack queries (types, cards, library, filters, comparison).

## 11. Testing

- Core: create a type blank and from Aircraft (copied keys, shared core attached, roles list
  made); key uniqueness and the reserved built-in key set; field add/rename/hide/delete/restore
  with values kept; label clash across a shared section's types refused; type delete refused
  with cards; merge rewrites single, multi and in-table values and re-indexes; delete-in-use
  clears; installer keeps owner edits across a second `installBuiltins` run; comparison lines
  up a copied section with its original.
- UI: the type editor (create, copy, add a number field with a unit, reorder, hide, delete,
  restore), the choice-list editor (rename, merge with count, delete in use), library default
  shows a new vehicle type, tile figures picked show on tiles, the card menu link.
- E2E: make "Helicopter" from Aircraft, add "Rotor diameter" (length), create a card, see it in
  the library with its tile figures, compare it with a sample aircraft (max speed on one row),
  merge two manufacturers, restart, everything holds.

## 12. Builder's calls (owner may override)

- Copied fields keep the original keys, so copies line up with their originals in comparisons
  and filters (§9.1).
- One level of nesting for owner-made tables.
- Kind and "measures" are fixed after creation.
- Built-in types' names, icons and category are editable; built-in sections, fields and types
  cannot be deleted, only hidden or renamed.
- Deleting a type needs it to have no cards at all until Round D's Trash exists.
- Owner-made sections can be deleted (with their fields, restorable); built-in sections cannot
  be hidden.
- Owner-made field keys carry an invisible `c_` prefix.
- Built-in fields' help text and built-in tables' columns are read-only.
- Deleted fields keep their index rows; readers filter by live fields.
- A merge also rewrites saved smart-collection filters and keeps the merged label as an alias.
- The new icons are drawn by the builder in the existing line style.

## 13. Left to the builder

- Exact layout and copy of the editors beyond the sketches; drag library (reuse whatever the
  gallery reorder uses).
- How deleted fields' index and reference rows are excluded (§7.3).
- Whether the field form is a side panel or a dialog.
- Default precision per quantity.
