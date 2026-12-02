import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValue } from '../../core/domain/types';
import { pendingSaves } from '../pending-saves';
import { errorMessage } from './types';

export type Parsed = { ok: true; value: FieldValue | undefined } | { ok: false; error: string };

const same = (a: FieldValue | undefined, b: FieldValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Click-to-edit state for text-like editors: a draft string, a debounced save while typing,
 * commit on Enter/blur, revert on Escape (undoing any save made during this edit, including one
 * still in flight), and saving the draft when the app closes or the editor goes away.
 * Saves run one after another, so a later save always starts from the result of the earlier one.
 */
export function useInlineEdit(opts: {
  value: FieldValue | undefined;
  format: (v: FieldValue | undefined) => string;
  parse: (text: string) => Parsed;
  onChange: (v: FieldValue | undefined) => Promise<void>;
  debounceMs?: number;
}) {
  const { value, format, parse, onChange, debounceMs = 400 } = opts;
  const [editing, setEditing] = useState(false);
  const [text, setTextState] = useState('');
  const [error, setError] = useState<string | null>(null);
  const editingRef = useRef(false);
  const original = useRef<FieldValue | undefined>(undefined);
  const lastSaved = useRef<FieldValue | undefined>(undefined);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textRef = useRef('');
  const latest = useRef({ parse, onChange });
  latest.current = { parse, onChange };

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  /** Queues `job` after any save already running; the result is tracked for the close flush. */
  const enqueue = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const run = chain.current.then(job, job);
    chain.current = run.catch(() => undefined);
    return pendingSaves.track(run);
  }, []);

  const save = useCallback(
    (draft: string): Promise<boolean> =>
      enqueue(async () => {
        const parsed = latest.current.parse(draft);
        if (!parsed.ok) {
          setError(parsed.error);
          return false;
        }
        if (same(parsed.value, lastSaved.current)) {
          setError(null);
          return true;
        }
        try {
          await latest.current.onChange(parsed.value);
          lastSaved.current = parsed.value;
          setError(null);
          return true;
        } catch (err) {
          setError(errorMessage(err));
          return false;
        }
      }),
    [enqueue],
  );

  const start = () => {
    original.current = value;
    lastSaved.current = value;
    const initial = format(value);
    textRef.current = initial;
    setTextState(initial);
    setError(null);
    editingRef.current = true;
    setEditing(true);
  };

  const setText = (t: string) => {
    textRef.current = t;
    setTextState(t);
    clearTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (latest.current.parse(t).ok) void save(t);
    }, debounceMs);
  };

  const commit = async () => {
    if (!editingRef.current) return; // e.g. the blur that follows Escape
    clearTimer();
    const ok = await save(textRef.current);
    if (ok && editingRef.current) {
      editingRef.current = false;
      setEditing(false);
    }
  };

  const cancel = () => {
    clearTimer();
    editingRef.current = false;
    setError(null);
    setEditing(false);
    const target = original.current;
    void enqueue(async () => {
      if (same(lastSaved.current, target)) return;
      await latest.current.onChange(target);
      lastSaved.current = target;
    }).catch(() => undefined);
  };

  useEffect(() => {
    if (!editing) return;
    return pendingSaves.onFlush(() => {
      clearTimer();
      void save(textRef.current);
    });
  }, [editing, save]);

  // Leaving the card (or app) while a debounced save is pending saves it instead of dropping it.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimer();
        void save(textRef.current);
      }
    },
    [save],
  );

  return { editing, start, text, setText, error, commit, cancel };
}
