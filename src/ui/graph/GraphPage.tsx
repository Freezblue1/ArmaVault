import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NodeChange } from '@xyflow/react';
import { arrange, placeNear } from '../../core/graph/arrange';
import { GRAPH_DROP_LIMIT, type CardBrief, type GraphShow } from '../../core/repo';
import type { LibraryQuery } from '../../core/search/query-types';
import { useRepos } from '../repo-context';
import { DEFAULT_QUERY, decodeQuery, LIBRARY_QUERY_KEY } from '../library/useLibraryQuery';
import { applyNodeChanges, GraphCanvas, GraphLegend } from './GraphCanvas';
import { GraphToolbar, LayoutBar } from './GraphToolbar';
import { graphKeys, readScratch, useCanvas, type CanvasState } from './useCanvas';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function GraphWorkspace(props: { layoutId: string | null; initial: CanvasState }) {
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [state, update] = useCanvas(props.layoutId, props.initial);
  const [notice, setNotice] = useState<string | null>(null);
  // Jobs can overlap (double-clicks, drops while focusing): busy until the last one ends.
  const [jobs, setJobs] = useState(0);
  const busy = jobs > 0;
  const layouts = useQuery({ queryKey: graphKeys.layouts, queryFn: () => repos.graph.list() }).data ?? [];

  const allIds = useMemo(() => state.nodes.map((n) => n.cardId), [state.nodes]);
  const briefsQuery = useQuery({
    queryKey: ['cards', 'graph', 'describe', allIds],
    queryFn: () => repos.graph.describe(allIds),
    placeholderData: (prev) => prev,
  });
  const briefs = useMemo(() => new Map<string, CardBrief>((briefsQuery.data ?? []).map((b) => [b.cardId, b])), [briefsQuery.data]);
  const visible = useMemo(() => state.nodes.filter((n) => briefs.has(n.cardId)), [state.nodes, briefs]);
  const visibleIds = useMemo(() => visible.map((n) => n.cardId).sort(), [visible]);
  const edges = useQuery({
    queryKey: ['cards', 'graph', 'edges', visibleIds, state.show],
    queryFn: () => repos.graph.graphEdges(visibleIds, state.show),
    placeholderData: (prev) => prev,
  }).data ?? [];

  /** Puts cards on the canvas near what they relate to; at most 300 per drop. */
  const addCards = useCallback(async (ids: string[], alreadyLeftOut = 0) => {
    const on = new Set(allIds);
    const fresh = [...new Set(ids)].filter((id) => !on.has(id));
    const take = fresh.slice(0, GRAPH_DROP_LIMIT);
    const leftOut = alreadyLeftOut + fresh.length - take.length;
    if (take.length) {
      const lines = await repos.graph.graphEdges([...visibleIds, ...take], state.show);
      const placed = placeNear(take, visible.map((n) => ({ id: n.cardId, x: n.x, y: n.y })), lines);
      // Another add may have landed meanwhile (double-clicks, overlapping drops): skip what's there now.
      update((s) => {
        const present = new Set(s.nodes.map((n) => n.cardId));
        const added = placed.filter((p) => !present.has(p.id));
        return added.length ? { ...s, nodes: [...s.nodes, ...added.map((p) => ({ cardId: p.id, x: p.x, y: p.y, pinned: false }))] } : s;
      });
    }
    setNotice(leftOut > 0
      ? `Added ${plural(take.length, 'card', 'cards')}; ${leftOut} left out — the canvas takes up to ${GRAPH_DROP_LIMIT} cards at a time.`
      : ids.length > 0 && take.length === 0 ? 'Those cards are already on the canvas.' : null);
  }, [allIds, visible, visibleIds, state.show, repos, update]);

  const run = (job: () => Promise<void>) => {
    setJobs((n) => n + 1);
    void job().catch((err: unknown) => setNotice(err instanceof Error ? err.message : String(err))).finally(() => setJobs((n) => n - 1));
  };

  const addFrom = (source: string) => run(async () => {
    let q: LibraryQuery;
    if (source === 'library') {
      q = decodeQuery(sessionStorage.getItem(LIBRARY_QUERY_KEY));
    } else if (source.startsWith('collection:')) {
      q = { ...DEFAULT_QUERY, conditions: [{ kind: 'collection', anyOf: [source.slice('collection:'.length)] }] };
    } else {
      const smart = await repos.smart.get(source.slice('smart:'.length));
      if (!smart) return;
      q = smart.query;
    }
    const on = new Set(allIds);
    const { total, items } = await repos.library.search(q, { limit: GRAPH_DROP_LIMIT + on.size, offset: 0 });
    await addCards(items.map((i) => i.id), total - items.length);
  });

  const focus = (cardId: string, levels: 1 | 2 | 3) => run(async () => {
    const near = await repos.graph.neighbours([cardId], levels, state.show, GRAPH_DROP_LIMIT - 1);
    await addCards([cardId, ...near.ids], near.leftOut);
  });

  const expand = (cardId: string) => run(async () => {
    const near = await repos.graph.neighbours([cardId], 1, state.show, GRAPH_DROP_LIMIT);
    await addCards(near.ids, near.leftOut);
  });
  const remove = (cardId: string) => update((s) => ({ ...s, nodes: s.nodes.filter((n) => n.cardId !== cardId) }));
  // Node boxes get stable callbacks that always reach the latest handlers.
  const handlers = useRef({ expand, remove });
  handlers.current = { expand, remove };
  const onExpand = useCallback((id: string) => handlers.current.expand(id), []);
  const onRemove = useCallback((id: string) => handlers.current.remove(id), []);
  const move = (changes: NodeChange[]) => update((s) => ({ ...s, nodes: applyNodeChanges(s.nodes, changes) }));
  const setShow = (show: GraphShow) => update((s) => ({ ...s, show }));
  const tidy = () => {
    const out = new Map(arrange(visible.map((n) => ({ id: n.cardId, x: n.x, y: n.y, pinned: n.pinned })), edges).map((p) => [p.id, p]));
    update((s) => ({ ...s, nodes: s.nodes.map((n) => {
      const p = out.get(n.cardId);
      return p && !n.pinned ? { ...n, x: p.x, y: p.y } : n;
    }) }));
  };
  const unpin = () => update((s) => (s.nodes.some((n) => n.pinned) ? { ...s, nodes: s.nodes.map((n) => ({ ...n, pinned: false })) } : s));

  const open = (id: string | null) => void navigate(id ? `/graph/${id}` : '/graph');
  const saveAs = async (name: string) => {
    const id = await repos.graph.create(name, { show: state.show, nodes: state.nodes });
    await client.invalidateQueries({ queryKey: graphKeys.layouts });
    open(id);
  };
  const rename = async (name: string) => {
    await repos.graph.rename(props.layoutId!, name);
    await client.invalidateQueries({ queryKey: graphKeys.layouts });
  };
  const del = async () => {
    await repos.graph.remove(props.layoutId!);
    await client.invalidateQueries({ queryKey: graphKeys.layouts });
    open(null);
  };

  return (
    <div className="library graph-page" data-testid="graph-page" aria-busy={busy}>
      <header className="library-head">
        <h1 className="library-title">Graph</h1>
      </header>
      <div className="library-controls graph-controls">
        <LayoutBar layoutId={props.layoutId} layouts={layouts} onOpen={open} onSaveAs={saveAs} onRename={rename} onDelete={del} />
        <GraphToolbar show={state.show} onShow={setShow} onAdd={(ids) => run(() => addCards(ids))} onAddFrom={addFrom}
          onFocus={focus} onArrange={tidy} onUnpin={unpin} busy={busy} />
      </div>
      {notice && <p className="cap-notice" role="status" data-testid="graph-notice">{notice}</p>}
      <GraphLegend edges={edges} />
      <div className="library-scroll">
        {visible.length === 0 && !briefsQuery.isPending ? (
          <p className="empty-main">
            This canvas is empty. Add cards by search, from a collection or the current library filter, or focus on a card to bring in
            everything related to it. Drag cards to place them; Arrange tidies the ones you haven’t placed.
          </p>
        ) : (
          <GraphCanvas nodes={visible} briefs={briefs} edges={edges} onMove={move} onExpand={onExpand} onRemove={onRemove} />
        )}
      </div>
    </div>
  );
}

/** Free graph: the scratch canvas at /graph, saved layouts at /graph/:layoutId (Phase 4 design §7). */
export function GraphPage() {
  const repos = useRepos();
  const { layoutId } = useParams();
  const layout = useQuery({
    queryKey: graphKeys.layout(layoutId ?? ''),
    queryFn: () => repos.graph.get(layoutId!),
    enabled: Boolean(layoutId),
    gcTime: 0,
    staleTime: 0,
  });
  if (!layoutId) return <GraphWorkspace key="scratch" layoutId={null} initial={readScratch()} />;
  if (layout.isPending) return null;
  if (!layout.data) {
    return (
      <div className="library">
        <header className="library-head"><h1 className="library-title">Graph</h1></header>
        <p className="empty-main">This layout no longer exists.</p>
      </div>
    );
  }
  const initial: CanvasState = {
    show: layout.data.show,
    nodes: layout.data.nodes.map((n) => ({ cardId: n.cardId, x: n.x, y: n.y, pinned: n.pinned })),
  };
  return <GraphWorkspace key={layoutId} layoutId={layoutId} initial={initial} />;
}
