# Armory Codex — Phase 4 design: free graph and timeline

Date: 2026-12-03
Status: draft, awaiting approval
Builds on: the main design, the Phase 2 design (library query, filter bar) and the Phase 3 design
(relations, React Flow, lineage).

## 1. Intent

Two ways to see the collection as a whole:
- a **free graph**: a canvas the owner curates, showing chosen cards and how they relate, saved as
  named layouts such as "WW2 Eastern Front" or "Cold War MBTs";
- a **timeline**: every vehicle's service life as a bar, grouped by nation, family, role or type, with
  wars and battles as background bands.

**Done when:** the owner can build and save a layout from a collection plus a focused card and reopen
it after a restart with the same cards, positions and visible relation kinds; the timeline shows the
sample vehicles grouped by nation with World War II and the Korean War as bands, and zooms from the
whole century to single years.

## 2. Goals, non-goals, anti-goals

**Goals**
- Graph: curated canvas; add by search, by collection/smart collection/library filter (≤ 300 cards per
  drop), by focus (card + 1–3 levels); double-click expands neighbours; remove from canvas; drag;
  "Arrange"; relation kinds toggled by category; optional layers for shared parts and links; named
  layouts that save automatically; a scratch canvas kept for the session.
- Timeline: same filters as the library; group by nation/family/role/type; bars from service entry to
  retirement with approximate and open ends; prototype-only bars; zoom century → years; war bands
  from the owner's war list plus battles/campaigns in the shown vehicles' track records.

**Non-goals (this phase)**
- Editing relations on the graph by drawing lines (add them from the Related panel).
- Exporting the graph or timeline as an image (phase 6 polish if wanted).
- Per-operator service periods on the timeline (bars use the card's own service dates).

**Anti-goals**
- A canvas that loses a saved arrangement, or silently drops cards that were added.
- A timeline that implies precision the data doesn't have (approximate dates look exact) or hides
  cards with no end date.
- Either view slowing to a crawl at the planned scale (timeline: thousands of rows; graph: 300+ nodes).

## 3. Decided by the owner

- Graph canvas is **curated**: starts empty; cards come in by search, collection/filter or focus; saved
  layouts remember cards, positions and visible relation kinds.
- Everything in the conversation playback (graph toolbar, line kinds and layers, placement and
  Arrange, auto-saving layouts, session scratch canvas; timeline filters, grouping incl. multi-nation,
  bar rules, zoom, war bands and "Edit wars").
- Technical approach left to the builder; chosen approach in §4.

## 4. Approaches considered

| Part | Chosen | Alternatives and why not |
|---|---|---|
| Graph arrangement | **d3-force** (`d3-force` 3.0.1) for "Arrange" and for placing new cards near neighbours; React Flow renders | ELK: heavy and hierarchy-oriented. Ring placement only: large drops become tangles. |
| Timeline rendering | **Custom React component**: fixed-height rows, only visible rows rendered, HTML bars over an SVG axis | vis-timeline: not React, hard to restyle, fuzzy/prototype bars need workarounds. Canvas: fastest but harder text, clicks and accessibility; unnecessary at this scale. |

## 5. Data model (migration 004)

```
graph_layout (id, name, show JSON, created_at, updated_at, deleted_at, is_sample)
  -- show: { categories: ('lineage'|'rival'|'shared'|'together'|'custom')[], sharedParts: boolean, links: boolean }
graph_layout_node (id, layout_id REFERENCES graph_layout, card_id REFERENCES card,
                   x REAL, y REAL, pinned INTEGER, created_at, updated_at, deleted_at, is_sample)
  UNIQUE (layout_id, card_id)
```
- Nodes of deleted cards are hidden (join on live cards) and come back when the card is restored.
- `deleteSamples` removes layout nodes that point at sample cards (foreign keys are on in the app).
- Default `show`: lineage, rival, shared, together, custom on; sharedParts and links off.

## 6. Core API

```ts
type GraphShow = { categories: RelationCategory[]; sharedParts: boolean; links: boolean };
type GraphNode = { cardId: string; name: string; typeKey: string; years: string; x: number; y: number; pinned: boolean };
type GraphEdge = { id: string; source: string; target: string; kind: 'relation' | 'shared' | 'link'; category?: RelationCategory; typeKey?: string; label: string };
class GraphRepo {
  list(): Promise<{ id: string; name: string; nodeCount: number }[]>;
  get(id: string): Promise<{ id: string; name: string; show: GraphShow; nodes: GraphNode[] } | null>;
  create(name: string, from?: { show: GraphShow; nodes: { cardId: string; x: number; y: number; pinned: boolean }[] }): Promise<string>;
  rename(id: string, name: string): Promise<void>; remove(id: string): Promise<void>;
  saveNodes(id: string, nodes: { cardId: string; x: number; y: number; pinned: boolean }[]): Promise<void>; // replaces the set
  setShow(id: string, show: GraphShow): Promise<void>;
}
// Pure / query helpers used by both saved and scratch canvases:
function graphEdges(cardIds: string[], show: GraphShow): Promise<GraphEdge[]>;          // in GraphRepo
function neighbours(cardIds: string[], levels: 1 | 2 | 3, show: GraphShow, limit = 300): Promise<string[]>; // in GraphRepo
function arrange(nodes: { id: string; x: number; y: number; pinned: boolean }[], edges: { source: string; target: string }[], opts?: { iterations?: number }): { id: string; x: number; y: number }[]; // src/core/graph/arrange.ts, d3-force, pinned nodes fixed, deterministic seed
function placeNear(newIds: string[], existing: { id: string; x: number; y: number }[], edges: { source: string; target: string }[]): { id: string; x: number; y: number }[];
class TimelineRepo {
  bars(q: LibraryQuery, groupBy: 'nations' | 'family' | 'role' | 'type'): Promise<{ groups: TimelineGroup[]; bands: TimelineBand[]; span: { from: number; to: number } }>;
}
type TimelineBar = { cardId: string; name: string; typeKey: string; start: FuzzyDate; end: FuzzyDate | null; openEnd: boolean; prototypeOnly: boolean };
type TimelineGroup = { key: string; label: string; bars: TimelineBar[] };
type TimelineBand = { conflictId: string; name: string; kind: 'war' | 'other'; start: FuzzyDate; end: FuzzyDate | null };
```

### 6.1 Rules (pinned)

**Graph**
- Edges: relations between canvas cards whose type category is in `show.categories`; when
  `show.sharedParts`, one "shares ‹part›" edge per pair of canvas vehicles referencing the same gun/
  engine (Phase 3 `PART_PATHS`); when `show.links`, an edge from a card to each canvas card it
  references in any field (e.g. tank → gun, tank → battle). Edge ids are stable per (kind, pair, type).
- Focus/expand use the same edge rules as what is visible (so hidden kinds don't pull cards in).
- A drop of more than 300 cards adds the first 300 (library order) and says how many were left out.
- New cards: `placeNear` puts each new card on a ring around the centroid of its already-placed
  neighbours (or around the canvas centre), avoiding overlaps; they are unpinned. Dragging pins a card.
  "Arrange" runs `arrange` on unpinned cards only, 300 iterations, deterministic (seeded) so the same
  graph arranges the same way.
- Saved layouts save nodes 600 ms after the last change and on close (pending-saves flush); renaming and
  deleting a layout never touches cards. The scratch canvas lives in session storage and offers
  "Save as layout".

**Timeline**
- Cards: the library query from the filter bar (default vehicles), max 5,000 rows; a notice when capped.
- Start = service entry; prototype-only cards (status prototype_only, or no service entry but a first
  prototype) start at first prototype, `prototypeOnly: true`, drawn hatched and at least one year wide.
  Cards with neither are listed in a "No dates" note with a count, not drawn.
- End = retirement; with no retirement (or status in service): `end: null`, `openEnd: true`, drawn to
  today with a fading end. Approximate start/end draw a soft gradient over one year.
- Year-only dates span the whole year; month dates the whole month (fuzzy bounds).
- Groups: by the chosen field's labels (choice labels; type names); a card with several values (e.g.
  two nations) appears in each of those groups; cards without a value go to "Not set" at the end.
  Groups ordered by label, bars within a group by start then name.
- Bands: conflict cards with kind War and "show as band" not set to No (`kind: 'war'`), plus
  conflicts referenced by the shown cards' engagements (`kind: 'other'`, lighter, thinner, drawn under
  war bands). Bands without a start date are skipped. A war with no end runs to today.
- Zoom: 4–120 px per year in steps (×1.5), axis ticks every 10/5/1 years depending on zoom; Ctrl+wheel
  zooms around the pointer; a "Fit" button fits the data span; horizontal scroll pans.
- Rows 28 px, group headers 32 px; only rows in view (plus a margin) are rendered.

## 7. UI

- **Graph page** (`/graph`, `/graph/:layoutId`): toolbar (layout select incl. "Scratch", Save as,
  Rename, Delete; Add cards (search), Add from (collection / smart collection / current library
  filter), Focus (card + levels), Arrange); visibility toggles; React Flow canvas with card boxes
  (stencil name, icon, years), coloured edges per category, legend; box menu: Open card, Show
  neighbours, Remove from canvas; empty state explaining how to add cards; notices for capped drops.
- **Timeline page** (`/timeline`): filter bar (reuse), group-by select, zoom buttons and Fit, "Edit
  wars" link (library filtered to conflicts of kind War), axis at top, war bands spanning all rows,
  group header rows, bars with name inside/after the bar, hover shows dates, click opens the card.
- Sidebar: "Graph" and "Timeline" under Library and Lineage.

## 8. Testing

- Unit: graph repo (create/get/rename/remove, saveNodes replaces the set, hidden for deleted cards,
  samples removed), edges per show settings (relations by category, shared parts, links), neighbours
  levels and limit, placeNear (no overlaps, near neighbours), arrange (pinned fixed, deterministic,
  connected nodes end closer than unconnected); timeline bars (start/end/openEnd/prototypeOnly, no-date
  count, multi-nation grouping, Not set, ordering), bands (war list incl. default-on, track-record
  conflicts, no-start skipped), zoom/tick math.
- UI: graph add by search and by collection, focus adds neighbours, toggles hide edges, drag + saved
  layout restore, remove from canvas; timeline renders groups and bars, group-by change, zoom changes
  bar width, band labels, click opens card.
- E2E: build a layout (collection + focus), restart, reopen with same cards; timeline on samples shows
  WW2 and Korea bands and Germany/Soviet groups.

## 9. Builder's calls (owner may override)

- Default visible kinds: all relation categories on; shared parts and links off.
- 300-card limit per drop and for focus; the timeline caps at 5,000 rows.
- Dragging pins a card; Arrange leaves pinned cards alone; "Unpin all" available in the toolbar.
- The timeline's "today" is the current year; cards with no dates are counted, not drawn.
- Battles/campaigns from track records appear as bands only for the vehicles currently shown.
