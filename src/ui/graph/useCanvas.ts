import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_GRAPH_SHOW, type GraphShow, type NodePlacement } from '../../core/repo';
import { pendingSaves } from '../pending-saves';
import { useRepos } from '../repo-context';

export type CanvasState = { show: GraphShow; nodes: NodePlacement[] };

export const SCRATCH_KEY = 'armory.graph.scratch';
export const SAVE_DELAY_MS = 600;
export const graphKeys = {
  layouts: ['cards', 'graph', 'layouts'] as const,
  layout: (id: string) => ['cards', 'graph', 'layout', id] as const,
};

/** The scratch canvas kept for this session (Phase 4 design §6.1). */
export function readScratch(): CanvasState {
  try {
    const raw = sessionStorage.getItem(SCRATCH_KEY);
    if (!raw) return { show: DEFAULT_GRAPH_SHOW, nodes: [] };
    const v = JSON.parse(raw) as Partial<CanvasState>;
    return { show: { ...DEFAULT_GRAPH_SHOW, ...v.show }, nodes: Array.isArray(v.nodes) ? v.nodes : [] };
  } catch {
    return { show: DEFAULT_GRAPH_SHOW, nodes: [] };
  }
}

/**
 * Canvas state that persists itself: the scratch canvas to session storage at once, a saved layout
 * 600 ms after the last change, on unmount and whenever pending saves are flushed (closing the app).
 */
export function useCanvas(layoutId: string | null, initial: CanvasState): [CanvasState, (fn: (s: CanvasState) => CanvasState) => void] {
  const repos = useRepos();
  const client = useQueryClient();
  const [state, setState] = useState(initial);
  const latest = useRef(initial);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveNow = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!layoutId || !dirty.current) return;
    dirty.current = false;
    const s = latest.current;
    void pendingSaves.track((async () => {
      await repos.graph.saveNodes(layoutId, s.nodes);
      await repos.graph.setShow(layoutId, s.show);
      await client.invalidateQueries({ queryKey: graphKeys.layouts });
    })()).catch(() => undefined);
  }, [layoutId, repos, client]);

  useEffect(() => pendingSaves.onFlush(saveNow), [saveNow]);
  useEffect(() => () => saveNow(), [saveNow]);

  const update = useCallback((fn: (s: CanvasState) => CanvasState) => {
    const next = fn(latest.current);
    if (next === latest.current) return;
    latest.current = next;
    setState(next);
    if (!layoutId) {
      sessionStorage.setItem(SCRATCH_KEY, JSON.stringify(next));
      return;
    }
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(saveNow, SAVE_DELAY_MS);
  }, [layoutId, saveNow]);

  return [state, update];
}
