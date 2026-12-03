# Phase 4 — Free Graph and Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A curated relation graph with saved layouts and a grouped service-life timeline with war bands.

**Architecture:** Layouts are rows in `graph_layout` / `graph_layout_node`; `GraphRepo` computes edges and neighbourhoods from relations, card links and shared parts; pure `arrange` (d3-force, seeded) and `placeNear` position cards; React Flow draws. `TimelineRepo` turns a library query into grouped bars and bands using indexed dates and `json_extract` for approximate flags; a custom row-virtualized component draws them.

**Tech Stack:** as Phase 3, plus `d3-force` 3.0.1 and `@types/d3-force` 3.0.10.

**Spec:** `docs/superpowers/specs/2026-12-03-phase-4-graph-timeline-design.md` (P4§N).

## Global Constraints

- All earlier constraints (strict TS, boundaries, std columns + `is_sample`, commits with Co-Authored-By, commit to `main`, push at phase end).
- P4§6.1 rules are binding: 300-card limit per drop/focus with a notice; dragging pins; Arrange moves only unpinned cards, seeded/deterministic, 300 iterations; layouts save 600 ms after change and on close; timeline caps at 5,000 rows with a notice; prototype-only bars ≥ 1 year, hatched; open ends run to today; multi-value groups repeat the bar; "Not set" last; bands = wars (show-as-band not No) + conflicts in shown cards' engagements; zoom 4–120 px/year in ×1.5 steps; rows 28 px, headers 32 px.
- Default `GraphShow`: all categories on, `sharedParts: false`, `links: false`.

## Review Focus

1. **A card on a saved layout is deleted, then restored** — it disappears from the canvas and comes back in the same place. Test in Task 1.
2. **Dropping a 400-card filter onto the graph** — 300 added, notice says 100 were left out; nothing hangs. Test in Task 4.
3. **Closing the app right after dragging a card** — the new position is saved. Test in Task 4 (pending-saves flush).
4. **Timeline with odd dates** (retirement before service entry; only design start; year-only and day dates mixed) — no negative or invisible bars; ordering stays sensible. Test in Task 3.
5. **A war card with no end date, or a battle with no dates** — the war runs to today, the dateless battle is skipped, nothing crashes. Test in Task 3.

---

## File Structure

```
src/core/db/migrations/004_graph.ts
src/core/repo/graph-repo.ts            GraphRepo (+ graphEdges, neighbours)
src/core/graph/arrange.ts              arrange(), placeNear()
src/core/repo/timeline-repo.ts         TimelineRepo.bars()
src/core/timeline/scale.ts             zoom steps, ticks, year ↔ px
src/ui/graph/GraphPage.tsx, GraphCanvas.tsx, GraphToolbar.tsx, useScratchGraph.ts
src/ui/timeline/TimelinePage.tsx, TimelineView.tsx
tests/unit/repo/graph-repo.test.ts, tests/unit/graph/arrange.test.ts,
tests/unit/repo/timeline-repo.test.ts, tests/unit/timeline/scale.test.ts,
tests/unit/ui/graph.test.tsx, tests/unit/ui/timeline.test.tsx, tests/e2e/phase4.spec.ts
```

---

### Task 1: Layout storage, edges and neighbours

**Files:** `004_graph.ts` (register), `graph-repo.ts` (register as `repos.graph`), sample-loader delete of layout nodes. Test `tests/unit/repo/graph-repo.test.ts`.

**Interfaces — Produces:** `GraphShow`, `GraphNode`, `GraphEdge`, `GraphRepo` methods `list/get/create/rename/remove/saveNodes/setShow/graphEdges/neighbours` exactly as P4§6.

- [ ] **Step 1: Failing tests** — create with nodes, `get` returns them with names/years; `saveNodes` replaces the set; rename/remove; `list` counts live nodes; a soft-deleted card's node is hidden and returns after restore in the same position (Review Focus 1); `graphEdges` returns relation edges only for visible categories, shared-part edges only with `sharedParts`, link edges (tank→gun) only with `links`, stable ids; `neighbours([t34], 1, show)` adds directly related cards, `2` adds the next ring, respects hidden categories, stops at `limit`; deleting samples removes nodes on sample cards without touching other nodes.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): graph layouts, edges and neighbourhoods`.

---

### Task 2: Arrange and placement

**Files:** add `d3-force@3.0.1`, `@types/d3-force@3.0.10`; create `src/core/graph/arrange.ts`. Test `tests/unit/graph/arrange.test.ts`.

**Interfaces — Produces:** `arrange(nodes, edges, opts?)`, `placeNear(newIds, existing, edges)` as P4§6; constants `NODE_W = 200`, `NODE_H = 70`, `MIN_GAP = 30`.

- [ ] **Step 1: Failing tests** — `arrange` never moves pinned nodes; same input → identical output twice; in a graph of two connected pairs, connected nodes end closer than unconnected; no two nodes overlap (centres ≥ NODE_W apart horizontally or ≥ NODE_H vertically); `placeNear` puts a new card within 400 px of its only neighbour, places cards with no neighbours around the centroid of all, and never overlaps existing cards; empty inputs return empty arrays.
- [ ] **Step 2–4:** FAIL → implement (d3-force `forceSimulation().stop()` + `tick(iterations)`, `forceLink`, `forceManyBody`, `forceCollide(NODE_W/2+MIN_GAP)`, seeded `randomSource`; pinned → `fx/fy`) → PASS.
- [ ] **Step 5: Commit** `feat(core): graph arrangement and placement`.

---

### Task 3: Timeline data and scale

**Files:** `timeline-repo.ts` (register as `repos.timeline`), `src/core/timeline/scale.ts`. Tests `tests/unit/repo/timeline-repo.test.ts`, `tests/unit/timeline/scale.test.ts`.

**Interfaces — Produces:** `TimelineRepo.bars(q, groupBy)` and the P4§6 types (bars also carry `startApprox: boolean`, `endApprox: boolean`, and the row's `groupKey`); `scale.ts`: `ZOOM_STEPS: number[]` (4 → 120 ×1.5, rounded to 0.1), `ticksFor(pxPerYear, from, to): number[]` (10/5/1-year spacing as px per year < 12 / < 40 / ≥ 40), `yearToX(year, from, pxPerYear)`, `fuzzyToYearFraction(d: FuzzyDate, edge: 'start' | 'end'): number`.

- [ ] **Step 1: Failing tests**
  - bars on a fixture: entry/retirement → start/end; no retirement → `end null, openEnd true`; `in_service` → openEnd; prototype-only → `prototypeOnly`, start = first prototype; neither date → excluded and counted in `noDates`.
  - retirement earlier than entry → end treated as entry year end (never negative) (Review Focus 4); only design start → counted in `noDates`.
  - approximate entry → `startApprox: true` (via `json_extract`).
  - group by nations: a card with two nations appears in both groups; card without nation in "Not set" last; groups by label; bars by start then name; group by role uses each type's role labels; by type uses type names.
  - bands: a War card with `timeline_band` unset is a band; set to No is not; a battle referenced in a shown card's engagements is `kind: 'other'`; a war with no end has `end: null`; a dateless battle is skipped (Review Focus 5).
  - query caps at 5,000 with `capped` count.
  - scale: zoom steps start 4, end ≤ 120, ×1.5; ticks spacing by zoom; `fuzzyToYearFraction({y:1942,m:8},'start') ≈ 1942.58`, `'end'` of `{y:1945}` = 1946.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): timeline bars, bands and scale`.

---

### Task 4: Graph page

**Files:** `GraphPage.tsx`, `GraphCanvas.tsx`, `GraphToolbar.tsx`, `useScratchGraph.ts`; routes `/graph`, `/graph/:layoutId`; sidebar `nav-graph`. Test `tests/unit/ui/graph.test.tsx`.

- Toolbar test ids: `graph-layout` (select; "Scratch" + layouts), `graph-save-as`, `graph-rename`, `graph-delete`, `graph-add-search` (opens CardPicker), `graph-add-from` (select: collection/smart/library filter), `graph-focus` (card + `graph-focus-levels`), `graph-arrange`, `graph-unpin`; toggles `graph-show-<category>`, `graph-show-shared`, `graph-show-links`; nodes `graph-node-<cardId>` (link opens card, `nodrag nopan`); node actions `graph-expand-<id>`, `graph-remove-<id>`; notice `graph-notice`.
- Saved layouts: node changes debounced 600 ms through `pendingSaves.track`; flush registered for close (Review Focus 3). Scratch: session storage key `armory.graph.scratch`.
- [ ] **Step 1: Failing tests** — add two cards by search → both nodes; add from collection → its cards; focus T-34 with 1 level (samples) adds its related cards; turning off Rivals removes the rival edge (React Flow edge element count by `data-testid` on custom edge or `.react-flow__edge` with `data-kind`); Save as "Eastern Front" → layout in select; remount `/graph/:id` → same nodes; `pendingSaves.flush()` after a simulated drag (call the canvas' `onNodesChange` via the exported handler or move via saveNodes path) persists positions; dropping 400 cards adds 300 with the notice (Review Focus 2); remove from canvas leaves the card in the library.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): free graph with saved layouts`.

---

### Task 5: Timeline page

**Files:** `TimelinePage.tsx`, `TimelineView.tsx`; route `/timeline`; sidebar `nav-timeline`. Test `tests/unit/ui/timeline.test.tsx`.

- Reuse `FilterBar` with its own URL query; `timeline-group` select; `timeline-zoom-in`, `timeline-zoom-out`, `timeline-fit`; `timeline-edit-wars` link to `/` with a type=conflict + kind War filter; bars `timeline-bar-<cardId>-<groupKey>` (style `left`/`width` in px, classes `open-end`, `approx-start`, `approx-end`, `prototype`); bands `timeline-band-<conflictId>` (class `war` / `other`); group headers `timeline-group-<key>`; notices for capped rows and no-date count.
- [ ] **Step 1: Failing tests** — samples grouped by nation show "Germany (1933–45)" and "Soviet Union" headers with Panther under Germany; World War II and Korean War bands present with class `war`, Battle of Kursk with `other`; zoom in widens the Panther bar; group by role moves bars; clicking a bar opens the card; an in-service card has `open-end`; only visible rows render when there are 2,000 rows (count of rendered bars < 200).
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): timeline with grouping, zoom and war bands`.

---

### Task 6: End-to-end

**Files:** `tests/e2e/phase4.spec.ts`.

- [ ] **Step 1: Specs** — (a) load samples; Graph: add from a collection containing Panzer IV H and Panther, focus T-34 (1941) 1 level, Save as "Eastern Front", restart, open the layout: same set of nodes. (b) Timeline: groups "Germany (1933–45)" and "Soviet Union", bands "World War II" and "Korean War", zoom in changes a bar's width, clicking Panther opens it.
- [ ] **Step 2: Run** `npm run test:e2e` — all pass.
- [ ] **Step 3: Commit** `test(e2e): Phase 4 graph and timeline`.

---

### Task 7: Review, changelog, tag, push

- [ ] Final whole-branch review; fix Critical/Important with failing tests first.
- [ ] `CHANGELOG.md` `## [0.4.0] - Phase 4: Graph and timeline`; README status line.
- [ ] Verify typecheck, lint, unit, cargo, E2E; commit; tag `v0.4.0-phase4`; push with tags.
