import { useMemo } from 'react';
import { Link } from 'react-router';
import { Controls, Handle, Position, ReactFlow, ReactFlowProvider, type Edge, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { layoutLineage } from '../../core/lineage/layout';
import type { LineageGraph } from '../../core/repo/relation-repo';
import { TypeIcon } from '../icons';
import { useCardTypes } from '../queries';

/** How each lineage link is drawn (Phase 3 design §7). */
export const EDGE_STYLES: Record<string, { label: string; dash?: string; width: number }> = {
  successor_of: { label: 'Successor', width: 2 },
  variant_of: { label: 'Variant', dash: '7 5', width: 2 },
  derived_from: { label: 'Derived from', dash: '2 4', width: 2 },
  prototype_of: { label: 'Prototype', width: 4 },
};

type CardNodeData = { name: string; icon: string; years: string; inScope: boolean; gen: number; cardId: string };

function CardNode(props: NodeProps<Node<CardNodeData>>) {
  const d = props.data;
  return (
    <div className={`lineage-node${d.inScope ? '' : ' faded'}`} data-testid={`lineage-node-${d.cardId}`} data-gen={d.gen}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <span className="lineage-icon"><TypeIcon icon={d.icon} /></span>
      <Link to={`/card/${d.cardId}`} className="lineage-name nodrag nopan">{d.name}</Link>
      {d.years && <span className="lineage-years">{d.years}</span>}
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { card: CardNode };

export function LineageCanvas(props: { graph: LineageGraph }) {
  const types = useCardTypes().data ?? [];
  const { nodes, edges, dropped } = useMemo(() => {
    const placed = layoutLineage(props.graph);
    const byId = new Map(props.graph.nodes.map((n) => [n.id, n]));
    const iconOf = (k: string) => types.find((t) => t.key === k)?.icon ?? '';
    const rfNodes: Node<CardNodeData>[] = placed.nodes.map((p) => {
      const n = byId.get(p.id)!;
      return {
        id: p.id, type: 'card', position: { x: p.x, y: p.y }, draggable: false,
        data: { name: n.name, icon: iconOf(n.typeKey), years: n.years, inScope: n.inScope, gen: p.gen, cardId: n.id },
      };
    });
    const droppedKeys = new Set(placed.dropped.map((d) => `${d.parent}>${d.child}`));
    const rfEdges: Edge[] = props.graph.edges
      .filter((e) => !droppedKeys.has(`${e.parent}>${e.child}`))
      .map((e, i) => {
        const s = EDGE_STYLES[e.typeKey] ?? { label: e.typeKey, width: 2 };
        return {
          id: `${e.parent}>${e.child}>${i}`, source: e.parent, target: e.child, type: 'smoothstep',
          style: { stroke: 'var(--gunmetal)', strokeWidth: s.width, ...(s.dash ? { strokeDasharray: s.dash } : {}) },
        };
      });
    const names = (id: string) => byId.get(id)?.name ?? '?';
    return { nodes: rfNodes, edges: rfEdges, dropped: placed.dropped.map((d) => `${names(d.parent)} → ${names(d.child)}`) };
  }, [props.graph, types]);

  return (
    <div className="lineage-wrap">
      {dropped.length > 0 && (
        <p className="cap-notice" role="status">
          {dropped.length === 1 ? '1 link is' : `${dropped.length} links are`} not shown because {dropped.length === 1 ? 'it makes' : 'they make'} a loop: {dropped.join(', ')}.
        </p>
      )}
      {props.graph.truncated && <p className="cap-notice" role="status">This lineage is large; showing the 300 cards closest to the one you chose.</p>}
      <div className="legend" aria-label="Line styles">
        {Object.entries(EDGE_STYLES).map(([k, s]) => (
          <span key={k} className="legend-item">
            <svg width="36" height="10" aria-hidden="true">
              <line x1="0" y1="5" x2="36" y2="5" stroke="currentColor" strokeWidth={s.width} strokeDasharray={s.dash} />
            </svg>
            {s.label}
          </span>
        ))}
      </div>
      <div className="lineage-canvas">
        <ReactFlowProvider>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView nodesConnectable={false} nodesDraggable={false}
            minZoom={0.2} maxZoom={1.5} proOptions={{ hideAttribution: true }}>
            <Controls showInteractive={false} />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
    </div>
  );
}
