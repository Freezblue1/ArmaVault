import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Controls, Handle, Position, ReactFlow, ReactFlowProvider, type Edge, type Node, type NodeChange, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { CardBrief, GraphEdge, NodePlacement } from '../../core/repo';
import { TypeIcon } from '../icons';
import { useCardTypes } from '../queries';

/** Colour (a theme variable) and dash of each kind of line, and its legend wording (Phase 4 design §7). */
export const LINE_KINDS: Record<string, { label: string; color: string; dash?: string; width: number }> = {
  lineage: { label: 'Lineage', color: 'var(--rel-lineage)', width: 2.5 },
  rival: { label: 'Rivals', color: 'var(--rel-rival)', width: 2 },
  shared: { label: 'Shared design', color: 'var(--rel-shared)', width: 2 },
  together: { label: 'Fought together', color: 'var(--rel-together)', width: 2 },
  custom: { label: 'Custom', color: 'var(--rel-custom)', width: 2 },
  parts: { label: 'Shared parts', color: 'var(--rel-parts)', dash: '6 4', width: 1.5 },
  links: { label: 'Links', color: 'var(--rel-links)', dash: '2 4', width: 1.5 },
};

export const lineKind = (e: GraphEdge): string => (e.kind === 'relation' ? e.category ?? 'custom' : e.kind === 'shared' ? 'parts' : 'links');

/** Applies React Flow moves to the saved placements; a dragged card becomes pinned. */
export function applyNodeChanges(nodes: NodePlacement[], changes: NodeChange[]): NodePlacement[] {
  const moves = new Map<string, { x: number; y: number }>();
  for (const c of changes) if (c.type === 'position' && c.position) moves.set(c.id, c.position);
  if (!moves.size) return nodes;
  return nodes.map((n) => {
    const m = moves.get(n.cardId);
    return m ? { cardId: n.cardId, x: Math.round(m.x), y: Math.round(m.y), pinned: true } : n;
  });
}

/**
 * Position changes that should reach the saved canvas: drags only when they end (with the box's
 * final position), other moves (keyboard) at once. Mid-drag frames stay inside React Flow.
 */
export function settledMoves(
  changes: { type: 'position'; id: string; position?: { x: number; y: number }; dragging?: boolean }[],
  flow: { id: string; position: { x: number; y: number } }[],
): NodeChange[] {
  const at = new Map(flow.map((n) => [n.id, n.position]));
  const out: NodeChange[] = [];
  for (const c of changes) {
    if (c.dragging === true) continue;
    const position = c.dragging === false ? at.get(c.id) ?? c.position : c.position;
    if (position) out.push({ type: 'position', id: c.id, position });
  }
  return out;
}

type CardNodeData = {
  cardId: string; name: string; icon: string; years: string; pinned: boolean; cover: string | null;
  onExpand: (id: string) => void; onRemove: (id: string) => void;
};

function CardNode(props: NodeProps<Node<CardNodeData>>) {
  const d = props.data;
  return (
    <div className={`lineage-node graph-node${d.pinned ? ' pinned' : ''}`} data-testid={`graph-node-${d.cardId}`}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="graph-node-head">
        <span className="lineage-icon"><TypeIcon icon={d.icon} /></span>
        {d.pinned && <span className="graph-pin" title="Pinned: Arrange leaves it where you put it">pinned</span>}
        <span className="graph-node-actions">
          <button type="button" className="btn btn-quiet nodrag nopan" data-testid={`graph-expand-${d.cardId}`}
            aria-label={`Show neighbours of ${d.name}`} title="Show neighbours" onClick={() => d.onExpand(d.cardId)}>+</button>
          <button type="button" className="btn btn-quiet nodrag nopan" data-testid={`graph-remove-${d.cardId}`}
            aria-label={`Remove ${d.name} from the canvas`} title="Remove from canvas" onClick={() => d.onRemove(d.cardId)}>×</button>
        </span>
      </div>
      {d.cover && <img className="graph-cover" src={d.cover} alt="" loading="lazy" />}
      <Link to={`/card/${d.cardId}`} className="lineage-name nodrag nopan">{d.name}</Link>
      {d.years && <span className="lineage-years">{d.years}</span>}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { card: CardNode };

/** React Flow boxes for the placements; a box whose position, pin and card are unchanged is reused as is. */
export function mergeFlowNodes(
  prev: Node<CardNodeData>[],
  placements: NodePlacement[],
  briefs: Map<string, CardBrief>,
  iconOf: (typeKey: string) => string,
  onExpand: (id: string) => void,
  onRemove: (id: string) => void,
): Node<CardNodeData>[] {
  const old = new Map(prev.map((n) => [n.id, n]));
  return placements.flatMap((p) => {
    const b = briefs.get(p.cardId);
    if (!b) return [];
    const o = old.get(p.cardId);
    const icon = iconOf(b.typeKey);
    const cover = b.cover?.thumb ?? null;
    if (o && o.data.cover === cover && o.position.x === p.x && o.position.y === p.y && o.data.pinned === p.pinned && o.data.name === b.name
      && o.data.years === b.years && o.data.icon === icon && o.data.onExpand === onExpand && o.data.onRemove === onRemove) return [o];
    return [{
      ...o, id: p.cardId, type: 'card', position: { x: p.x, y: p.y },
      data: { cardId: p.cardId, name: b.name, icon, years: b.years, pinned: p.pinned, cover, onExpand, onRemove },
    }];
  });
}

export function GraphCanvas(props: {
  nodes: NodePlacement[];
  briefs: Map<string, CardBrief>;
  edges: GraphEdge[];
  onMove: (changes: NodeChange[]) => void;
  onExpand: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const types = useCardTypes().data;
  const { briefs, onExpand, onRemove } = props;
  const [flowNodes, setFlowNodes] = useState<Node<CardNodeData>[]>([]);
  const current = useRef(flowNodes);

  useEffect(() => {
    const iconOf = (k: string) => types?.find((t) => t.key === k)?.icon ?? '';
    const next = mergeFlowNodes(current.current, props.nodes, briefs, iconOf, onExpand, onRemove);
    current.current = next;
    setFlowNodes(next);
  }, [props.nodes, briefs, types, onExpand, onRemove]);

  const edges = useMemo<Edge[]>(() => props.edges.map((e) => {
    const k = LINE_KINDS[lineKind(e)]!;
    return {
      id: e.id, source: e.source, target: e.target, label: e.label, data: { kind: lineKind(e) },
      style: { stroke: k.color, strokeWidth: k.width, ...(k.dash ? { strokeDasharray: k.dash } : {}) },
      labelStyle: { fontSize: 11, fill: k.color },
    };
  }), [props.edges]);

  return (
    <div className="lineage-canvas graph-canvas">
      <ReactFlowProvider>
        <ReactFlow
          nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} fitView nodesConnectable={false}
          onNodesChange={(changes) => {
            const next = changes.applyTo(current.current);
            current.current = next;
            setFlowNodes(next);
            const moves = settledMoves(changes.getByType('position'), next);
            if (moves.length) props.onMove(moves);
          }}
          onNodeDoubleClick={(_, node) => onExpand(node.id)}
          minZoom={0.1} maxZoom={1.5} proOptions={{ hideAttribution: true }}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}

/** Legend with how many lines of each kind are on the canvas. */
export function GraphLegend(props: { edges: GraphEdge[] }) {
  const counts = new Map<string, number>();
  for (const e of props.edges) counts.set(lineKind(e), (counts.get(lineKind(e)) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <div className="legend" aria-label="Lines on the canvas">
      {Object.entries(LINE_KINDS).filter(([k]) => counts.has(k)).map(([k, s]) => (
        <span key={k} className="legend-item" data-testid={`graph-legend-${k}`}>
          <svg width="36" height="10" aria-hidden="true">
            <line x1="0" y1="5" x2="36" y2="5" style={{ stroke: s.color }} strokeWidth={s.width} strokeDasharray={s.dash} />
          </svg>
          {s.label} <span className="nav-count">{counts.get(k)}</span>
        </span>
      ))}
    </div>
  );
}
