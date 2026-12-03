# Phase 3 — Relations and Lineage Tree Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Typed two-way relations between cards, a Related panel, owner-defined relation types and a lineage tree laid out in generation rows.

**Architecture:** Relations are rows in `relation` typed by `relation_type` (data, installed like other built-ins), read from both sides by `RelationRepo`. A pure `layoutLineage` places a lineage graph in generation rows ordered by date; React Flow draws it.

**Tech Stack:** as Phase 2, plus `@xyflow/react` 13.0.3.

**Spec:** `docs/superpowers/specs/2026-12-03-phase-3-relations-design.md` (P3§N), on the main design and Phase 2 design.

## Global Constraints

- All earlier constraints (strict TS, boundaries, std columns + `is_sample`, SI, commits with Co-Authored-By, commit to `main`, push at phase end).
- Relation reads "from ‹label› to"; from the other side "to ‹inverse_label› from"; symmetric types use one label (P3§5).
- Rules of P3§5.2 are binding: no self relation; no duplicates (symmetric A→B ≡ B→A); re-adding revives; hidden when either card is deleted; removal is soft with 8 s undo; custom types never draw the tree.
- Lineage: `from_is_child` → parent = to; `from_is_parent` → parent = from. Generation = 0 with no included parent, else 1 + max(parent gen). Row order by date key (service entry → first prototype → design start, min bound), undated last, then name. Column 220 px, row 150 px, rows centred on the widest (P3§6.1).

## Review Focus

1. **Circular lineage entered by mistake** (A successor of B, B successor of A) — tree renders, one link reported as left out, nothing hangs. Test in Task 2.
2. **The same link entered from both cards** (Panther successor of Panzer IV, then on Panzer IV "Predecessor of: Panther") — one relation, not two. Test in Task 1.
3. **Deleting a card that has relations, then restoring it** — relations disappear from the other card and come back. Test in Task 1.
4. **A family whose members link outward** (Panzer IV family linking to Panther) — outside cards appear faded, edges between them drawn, no others pulled in. Test in Task 2.
5. **Deleting a custom relation type that is in use** — confirm states the count; its relations vanish from both cards. Test in Task 1 (repo) and Task 5 (UI).

---

## File Structure

```
src/core/db/migrations/003_relations.ts
src/core/builtin/relation-types.ts            BUILTIN_RELATION_TYPES (installed by installBuiltins)
src/core/repo/relation-repo.ts                RelationRepo
src/core/lineage/layout.ts                    layoutLineage()
src/core/sample/sample-data.ts                + SAMPLE_RELATIONS
src/core/sample/sample-loader.ts              load/delete relations
src/ui/card/RelatedPanel.tsx                  replaces LinkedPanel usage in CardView (LinkedPanel content kept as a section)
src/ui/card/AddRelation.tsx
src/ui/lineage/LineagePage.tsx, LineageCanvas.tsx
src/ui/settings/RelationTypes.tsx
tests/unit/repo/relation-repo.test.ts, tests/unit/lineage/layout.test.ts,
tests/unit/ui/related-panel.test.tsx, tests/unit/ui/lineage.test.tsx, tests/unit/ui/relation-types.test.tsx,
tests/e2e/phase3.spec.ts
```

---

### Task 1: Relation storage and repository

**Files:** Create `003_relations.ts` (register), `builtin/relation-types.ts`, `repo/relation-repo.ts` (register as `repos.relations`); modify `builtin/install.ts`. Test `tests/unit/repo/relation-repo.test.ts`.

**Interfaces — Produces:** the P3§6 types and `RelationRepo` methods `types`, `createType`, `deleteType`, `add`, `remove`, `restore`, `forCard` exactly as written there; errors are `Error` with messages `"A card cannot be related to itself"`, `"These cards are already linked this way"`, `"Built-in relation types cannot be deleted"`.

- [ ] **Step 1: Failing tests**
  - built-ins installed with P3§5.1 keys/labels/inverse/category/lineage; reinstall idempotent.
  - add Panther *successor_of* Panzer IV → `forCard(panther)` has `{label:'Successor of', otherName:'Panzer IV', direction:'out'}`; `forCard(pz4)` has `{label:'Predecessor of', otherName:'Panther', direction:'in'}`.
  - symmetric *faced_in_combat* reads "Faced in combat" from both sides; adding B→A after A→B throws duplicate (Review Focus 2); adding Panzer IV *predecessor* view (i.e. same type successor_of Panther→Pz IV again) throws duplicate.
  - self relation throws; remove then add revives the same id; `restore(id)` after remove brings it back.
  - soft-delete Panther → `forCard(pz4)` empty; restore card → back (Review Focus 3).
  - custom type "Licence-built as" / "Licence-built from" works both ways; `deleteType` returns `{relations: 1}` and the relation vanishes from both sides (Review Focus 5); deleting a built-in throws.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): typed two-way relations`.

---

### Task 2: Shared parts, lineage scope and layout

**Files:** Create `src/core/lineage/layout.ts`; extend `relation-repo.ts` with `sharedParts` and `lineage`. Tests `tests/unit/lineage/layout.test.ts`, extend relation-repo tests.

**Interfaces — Produces:** `sharedParts`, `lineage`, `LineageGraph`, `layoutLineage` as in P3§6.

- [ ] **Step 1: Failing tests**
  - `sharedParts(tiger)` lists the KwK 36 with the other live tank that mounts it (main or secondary), not deleted ones; engines likewise; a gun used by no one else is not listed.
  - `lineage({cardId})` returns the whole connected component (grandparent, siblings, grandchildren) and only lineage-type edges with parent/child resolved per P3§6.1 (prototype_of flips).
  - `lineage({familyKey:'panzer_iv'})`: family members `inScope:true`, a Panther linked to a member `inScope:false`, a card two links outside not included (Review Focus 4).
  - `layoutLineage`: root gen 0, children gen 1, a node with parents at gen 0 and 2 gets gen 3; rows ordered by date key, undated last, ties by name; x of a row centred on the widest row (220 px columns); y = gen × 150.
  - cycle A→B→A: returns all nodes, `dropped` has exactly one edge, no infinite loop (Review Focus 1).
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): shared parts, lineage scope and generation-row layout`.

---

### Task 3: Sample relations

**Files:** Modify `sample-data.ts` (`SAMPLE_RELATIONS: { from: string; type: string; to: string }[]` by sample key, per P3§8), `sample-loader.ts` (load after cards; delete in `deleteSamples`). Test extend `tests/unit/sample/sample.test.ts`.

- [ ] **Step 1: Failing tests** — after load, `forCard(Panzer IV H)` includes "Predecessor of: Panther Ausf. A" and "Faced in combat: T-34 (1941)"; T-34 family lineage has 2 nodes in 2 generations; after delete, no `relation` rows remain and a user relation to a user card survives.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): sample relations`.

---

### Task 4: Related panel

**Files:** Create `RelatedPanel.tsx`, `AddRelation.tsx`; modify `CardView.tsx` (use RelatedPanel; keep Phase 1 link groups inside it). Test `tests/unit/ui/related-panel.test.tsx`; update `linked-panel.test.tsx` selectors if needed.

- Panel `related-panel` (keep `linked-panel` test id on the links section). Groups by worded label (`related-group-<label>` role group with aria-label = label); remove buttons `remove-relation-<id>` with undo toast (`undo-delete` reused); "Add relation" (`add-relation`) → type select (`relation-type`, options worded "This card is … of"), card picker (reuse `CardPicker`, single choice), note input (`relation-note`), `relation-save`; inline error. "Shares main gun with"/"Shares engine with" groups. "Show lineage" link (`show-lineage`) to `/lineage?card=<id>` when any lineage relation exists.
- [ ] **Step 1: Failing tests** — add Panther successor of Panzer IV from the Panther page → group "Successor of" shows Panzer IV; open Panzer IV → group "Predecessor of" shows Panther; adding it again shows the duplicate error; remove → gone, undo → back; shared gun group lists the other tank; Show lineage visible only with a lineage relation.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): related panel with add, remove and shared parts`.

---

### Task 5: Lineage page and relation types in Settings

**Files:** Add `@xyflow/react@13.0.3`; create `LineagePage.tsx`, `LineageCanvas.tsx`, `RelationTypes.tsx`; route `/lineage`; sidebar `nav-lineage`; Settings section. Polyfill `ResizeObserver`/`DOMMatrixReadOnly` in `tests/unit/ui/setup.ts` for React Flow. Tests `tests/unit/ui/lineage.test.tsx`, `tests/unit/ui/relation-types.test.tsx`.

- Lineage page: family select (`lineage-family`, families in use) or card search (reuse `CardPicker` single); URL params `family` / `card`; canvas with nodes `lineage-node-<id>` (stencil name, icon, years; `faded` class when out of scope), edges styled per type with legend; dropped-loop notice; empty state "Add lineage links (successor, variant, derived from, prototype) from a card's Related panel to see its tree here."; node click opens the card.
- Settings → Relation types: list (`relation-type-row-<key>`, built-in marked), add form (`new-relation-label`, `new-relation-inverse`, `new-relation-symmetric`, `new-relation-category`, `new-relation-save`), delete custom with confirm stating the count (`delete-relation-type-<key>`, `confirm-delete-relation-type`).
- [ ] **Step 1: Failing tests** — `/lineage?card=<t34>` on samples renders both T-34 nodes with T-34-85 in a lower row (node style top greater); family select "T-34" gives the same; clicking a node opens the card; a cycle shows the notice; Settings adds "Licence-built as" / "Licence-built from" and it appears in the Add relation type select; deleting it asks with the count (Review Focus 5).
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): lineage tree and custom relation types`.

---

### Task 6: End-to-end

**Files:** Create `tests/e2e/phase3.spec.ts`.

- [ ] **Step 1: Specs** — (a) create two tanks, link "B successor of A" in B's Related panel, restart, open A: "Predecessor of: B". (b) Load samples, open `Lineage`, choose family T-34: two boxes in two rows; click T-34-85 opens it.
- [ ] **Step 2: Run** `npm run test:e2e` — all pass (earlier phases too).
- [ ] **Step 3: Commit** `test(e2e): Phase 3 relations and lineage`.

---

### Task 7: Review, changelog, tag, push

- [ ] Final whole-branch review; fix Critical/Important with failing tests first.
- [ ] `CHANGELOG.md` `## [0.3.0] - Phase 3: Relations and lineage tree`; README status line.
- [ ] Verify typecheck, lint, unit, cargo, E2E; commit; tag `v0.3.0-phase3`; `git push origin main --tags`.
