import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnnotationShape } from '../../core/annotation/shapes';
import { pendingSaves } from '../pending-saves';
import { invalidateCards } from '../queries';
import { useRepos } from '../repo-context';

export const SAVE_DELAY_MS = 600;
export const HISTORY_STEPS = 50;
/** Kept outside `['cards']`: the editor writes it, so card refetches never race an open editor. */
export const annotationKey = (imageId: string) => ['annotation', imageId] as const;

export function useAnnotationShapes(imageId: string, enabled = true) {
  const repos = useRepos();
  return useQuery({ queryKey: annotationKey(imageId), queryFn: () => repos.media.annotation(imageId), staleTime: Infinity, enabled });
}

type History = { past: AnnotationShape[][]; present: AnnotationShape[]; future: AnnotationShape[][]; mergeKey: string | null };

/**
 * A drawing with undo/redo (50 steps) that saves itself 600 ms after the last change, on unmount and
 * whenever pending saves are flushed (Phase 5 design §7.2). `commit(next, mergeKey)` folds repeated
 * edits with the same key (typing into a label) into one undo step.
 */
export function useAnnotation(imageId: string, initial: AnnotationShape[]) {
  const repos = useRepos();
  const client = useQueryClient();
  const [h, setH] = useState<History>({ past: [], present: initial, future: [], mergeKey: null });
  const latest = useRef(initial);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const saveNow = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    const shapes = latest.current;
    client.setQueryData(annotationKey(imageId), shapes);
    void pendingSaves.track((async () => {
      await repos.media.saveAnnotation(imageId, shapes);
      setSaveFailed(false);
      await invalidateCards(client);
    })()).catch(() => {
      // Keep the drawing as unsaved: the next change, Try again or closing saves it again.
      if (latest.current === shapes) dirty.current = true;
      setSaveFailed(true);
    });
  }, [imageId, repos, client]);

  const retry = useCallback(() => {
    dirty.current = true;
    saveNow();
  }, [saveNow]);

  useEffect(() => pendingSaves.onFlush(saveNow), [saveNow]);
  useEffect(() => () => saveNow(), [saveNow]);

  const changed = useCallback((next: AnnotationShape[]) => {
    latest.current = next;
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(saveNow, SAVE_DELAY_MS);
  }, [saveNow]);

  const commit = useCallback((next: AnnotationShape[], mergeKey: string | null = null) => {
    setH((cur) => {
      if (next === cur.present) return cur;
      const merge = mergeKey !== null && mergeKey === cur.mergeKey;
      const past = merge ? cur.past : [...cur.past, cur.present].slice(-HISTORY_STEPS);
      return { past, present: next, future: [], mergeKey };
    });
    changed(next);
  }, [changed]);

  const undo = useCallback(() => {
    setH((cur) => {
      const prev = cur.past[cur.past.length - 1];
      if (!prev) return cur;
      changed(prev);
      return { past: cur.past.slice(0, -1), present: prev, future: [cur.present, ...cur.future], mergeKey: null };
    });
  }, [changed]);

  const redo = useCallback(() => {
    setH((cur) => {
      const [next, ...rest] = cur.future;
      if (!next) return cur;
      changed(next);
      return { past: [...cur.past, cur.present], present: next, future: rest, mergeKey: null };
    });
  }, [changed]);

  return { shapes: h.present, commit, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0, saveFailed, retry };
}
