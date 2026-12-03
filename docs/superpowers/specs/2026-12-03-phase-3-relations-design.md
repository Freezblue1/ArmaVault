# Armory Codex — Phase 3 design: relations and lineage tree

Date: 2026-12-03
Status: draft, awaiting approval
Builds on: `2026-12-02-armory-codex-design.md` (main design; §7.7 relations) and the Phase 2 design.

## 1. Intent

Let the owner connect cards the way they think about them (this tank replaced that one, these two
met at Kursk, these share a chassis) and see a family's history as a tree. Relations are typed and
two-way: entering a link once shows it, correctly worded, on both cards.

**Done when:** "Panther Ausf. A is successor of Panzer IV Ausf. H" entered on the Panther shows
"Predecessor of: Panther Ausf. A" on the Panzer IV; the T-34 family's lineage tree shows its cards
in generation rows ordered by date; the brief's tests (relation symmetry; E2E "linking two cards")
pass.

## 2. Goals, non-goals, anti-goals

**Goals**
- Built-in relation types from the brief, plus owner-defined types (Settings), all stored as data.
- One stored record per relation, shown from both sides with the right wording.
- "Shares main gun with" / "Shares engine with" derived automatically from existing gun/engine links.
- Related panel on every card (replaces "Linked cards"), with add and remove.
- Lineage tree for a family or a card: generation rows, dated left to right, pan/zoom, click to open.
- Sample data gains a handful of relations so the tree and panel can be tried immediately.

**Non-goals (this phase)**
- Free graph of all relations (phase 4), timeline (phase 4).
- Suggesting rivals from shared battles.
- Filtering the library by relations.

**Anti-goals**
- A relation that shows on one card but not the other, or with the wrong wording.
- Duplicate relations from entering the same link twice (or from both sides).
- A tree that silently drops cards or hangs on a circular lineage entered by mistake.

## 3. Decided by the owner

- Tree layout: **generations as rows** — a parent is always one row above its children; each row
  is ordered left to right by date.
- Everything in the conversation playback: which relation types draw the tree; family or card entry;
  "Show lineage" from a card; Lineage in the sidebar; the Related panel contents; custom relation
  types in Settings; no rival suggestions this phase.
- Technical approach left to the builder; chosen approach in §4.

## 4. Approaches considered (tree layout)

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **Own layout function + React Flow (`@xyflow/react` 13) for drawing.** A pure function assigns generations and row order; React Flow renders nodes/edges with pan, zoom and click. | Exactly the owner's rule, deterministic and unit-testable; React Flow is reused by phase 4. Cost: edge crossings are not minimised beyond what date order gives. |
| B | ELK layered layout (elkjs). | Strong crossing reduction, but fights strict date order within rows; large dependency; async worker. |
| C | Hand-drawn SVG. | Light, but re-implements pan/zoom/interaction that phase 4 needs anyway. |

## 5. Data model (migration 003)

```
relation_type (
  id, key UNIQUE, label, inverse_label, symmetric INTEGER, category TEXT
    CHECK (category IN ('lineage','rival','shared','together','custom')),
  lineage TEXT CHECK (lineage IN ('from_is_child','from_is_parent') OR lineage IS NULL),
  is_builtin, sort_order, created_at, updated_at, deleted_at, is_sample
)
relation (
  id, relation_type_id REFERENCES relation_type, from_card_id REFERENCES card,
  to_card_id REFERENCES card, note TEXT, created_at, updated_at, deleted_at, is_sample
)
INDEX relation(from_card_id), relation(to_card_id), relation(relation_type_id)
```

A relation reads "**from** ‹label› **to**" (e.g. Panther *successor of* Panzer IV). Seen from the
**to** card it reads "to ‹inverse_label› from" (Panzer IV *predecessor of* Panther). Symmetric types
use the same label both ways.

### 5.1 Built-in types (installed/upgraded by `installBuiltins`, keyed by `key`)

| key | label | inverse | category | lineage |
|---|---|---|---|---|
| successor_of | Successor of | Predecessor of | lineage | from_is_child |
| variant_of | Variant of | Has variant | lineage | from_is_child |
| derived_from | Derived from | Basis for | lineage | from_is_child |
| prototype_of | Prototype of | Has prototype | lineage | from_is_parent |
| faced_in_combat | Faced in combat | (same) | rival | — |
| designed_to_counter | Designed to counter | Countered by | rival | — |
| shares_chassis_with | Shares chassis with | (same) | shared | — |
| escorted | Escorted | Escorted by | together | — |
| combined_arms_with | Combined arms with | (same) | together | — |

"Same gun" and "same engine" are **not stored**: two live vehicles referencing the same gun (any of
`main_guns.gun`, `secondary_weapons.gun`, `guns.gun`, `defensive_guns.gun`) or engine
(`engines.engine`) are shown as sharing it, from `card_ref`.

### 5.2 Rules (pinned)

- No relation from a card to itself.
- No duplicates: the same type between the same two cards is rejected; for symmetric types A→B and
  B→A count as the same. Adding an existing (soft-deleted) relation revives it.
- Relations whose either card is deleted are hidden everywhere; restoring the card brings them back.
- Removing a relation soft-deletes it (undo via toast, 8 s, same pattern as card delete).
- Custom types: label required, inverse label required unless "same both ways"; category is
  `custom` unless the owner picks rival/shared/together; custom types never draw the lineage tree
  (`lineage` NULL). Built-in types cannot be deleted; custom types can (their relations are
  soft-deleted with them, after a confirm that states how many).
- Sample relations are `is_sample` and removed by "Delete sample data".

## 6. Core API

```ts
type RelationType = { id; key; label; inverseLabel: string | null; symmetric: boolean; category; lineage: 'from_is_child' | 'from_is_parent' | null; isBuiltin: boolean };
type RelationView = {                     // a relation seen from one card
  id: string; typeKey: string; category: string; label: string;     // already worded for this side
  otherId: string; otherName: string; otherTypeKey: string; note: string | null; direction: 'out' | 'in';
};
class RelationRepo {
  types(): Promise<RelationType[]>;
  createType(input: { label: string; inverseLabel?: string; symmetric: boolean; category?: 'rival'|'shared'|'together'|'custom' }): Promise<RelationType>;
  deleteType(id: string): Promise<{ relations: number }>;   // custom only
  add(input: { typeKey: string; fromId: string; toId: string; note?: string }): Promise<string>; // relation id
  remove(id: string): Promise<void>; restore(id: string): Promise<void>;
  forCard(cardId: string): Promise<RelationView[]>;          // live relations, live other card
  sharedParts(cardId: string): Promise<{ part: 'gun' | 'engine'; partId: string; partName: string; cards: { id: string; name: string }[] }[]>;
  lineage(scope: { familyKey: string } | { cardId: string }): Promise<LineageGraph>;
}
type LineageGraph = {
  nodes: { id; name; typeKey; dateKey: number | null; years: string; inScope: boolean }[];
  edges: { parent: string; child: string; typeKey: string }[];
};
function layoutLineage(g: LineageGraph): { nodes: { id; gen: number; order: number; x: number; y: number }[]; dropped: { parent; child }[] };
```

### 6.1 Lineage scope and layout (pinned)

- Lineage edges come from relations whose type has `lineage` set: `from_is_child` → parent = to;
  `from_is_parent` → parent = from.
- **Card scope:** the card's whole connected lineage component (both directions, any depth), max
  300 nodes (beyond that: show the nearest 300 by link distance and say so).
- **Family scope:** all live cards whose `family` is the chosen key (`inScope: true`) plus cards one
  lineage link away (`inScope: false`, drawn faded); edges among included cards.
- **Cycles** (entered by mistake): broken deterministically by dropping the edge that closes the
  cycle in a DFS from nodes ordered by date then name; dropped edges are returned and the tree shows
  "1 link not shown because it makes a loop: A → B".
- **Generation** = 0 for nodes with no included parent, else 1 + max(parent generation).
- **Row order**: by `dateKey` (service entry, else first prototype, else design start; min bound),
  undated last, then name.
- **Positions**: column width 220 px, row height 150 px; each row centred on the widest row.

## 7. UI

- **Related panel** (card page, replaces "Linked cards"):
  - Relations grouped by worded label for this side ("Successor of", "Predecessor of", "Faced in
    combat"…), each with link, note tooltip, and remove (×, undo toast).
  - "Add relation": relation type select (built-in and custom, worded from this card: "This card is
    *successor of* …"), card picker, optional note, Add. Errors (duplicate, self) shown inline.
  - "Shares main gun with" / "Shares engine with" lists (per gun/engine).
  - The Phase 1 links/backlinks groups, unchanged.
  - "Show lineage" button when the card has any lineage relation (opens `/lineage?card=<id>`).
- **Lineage page** (`/lineage`, sidebar entry "Lineage"): scope picker (family select, or card
  search); React Flow canvas with card boxes (stencil name, type icon, years); edge styles per
  lineage type with a legend; faded out-of-scope cards; fit-to-view on load; click opens the card;
  empty state explains how to add lineage links.
- **Settings → Relation types**: list (built-in marked), add custom type (label, inverse label or
  "same both ways", category), delete custom type with confirm.

## 8. Sample data additions

Relations among samples (all `is_sample`), limited to well-known facts:

| from | relation | to |
|---|---|---|
| T-34-85 | variant of | T-34 (1941) |
| IS-2 | successor of | KV-1 |
| Centurion Mk 3 | successor of | Cromwell |
| M26 Pershing | successor of | M4A3E8 Sherman |
| Panther Ausf. A | successor of | Panzer IV Ausf. H |
| Spitfire Mk IX | designed to counter | Fw 190 A-8 |
| MiG-15bis | faced in combat | F-86F Sabre |
| P-51D Mustang | faced in combat | Fw 190 A-8 |
| T-34 (1941) | faced in combat | Panzer IV Ausf. H |

The T-34 family (T-34 (1941), T-34-85) gives the family view a two-generation tree.

## 9. Testing

- Unit: relation symmetry (both sides, wording, symmetric types), duplicate/self rejection and
  revive, hidden when a card is deleted, custom type create/delete, shared parts, lineage scope
  (card component, family + faded neighbours), layout (generations, date order, undated last,
  cycle breaking, centring), sample relations removed with samples.
- UI: add/remove relation from the panel (and reverse appears on the other card), undo, Show
  lineage, lineage page renders boxes in rows, custom type in Settings.
- E2E: link two cards through the panel and see the reverse after restart; open the T-34 lineage.

## 10. Builder's calls (owner may override)

- Lineage tree starts from service entry dates; prototype-only cards use first prototype.
- Custom relation types never draw the lineage tree.
- Removing a relation is undoable for 8 s; relation types are deleted only after a confirm.
- 300-node cap on card-scope trees.
- React Flow minimap/controls: zoom buttons and fit-to-view only (no minimap).
