import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValue } from '../../core/domain/types';
import { pendingSaves } from '../pending-saves';
import { errorMessage } from './types';

export type Parsed = { ok: true; value: FieldValue | undefined } | { ok: false; error: string };

const same = (a: FieldValue | undefined, b: FieldValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Click-to-edit state for text-like editors: a draft string, a debounced save while typing,
 * commit on Enter/blur, revert on Escape (undoing any save made during this edit), and a flush
 * hook so the app can save the draft before it closes.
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
  const original = useRef<FieldValue | undefined>(undefined);
  const lastSaved = useRef<FieldValue | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textRef = useRef('');

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const save = useCallback(
    async (draft: string): Promise<boolean> => {
      const parsed = parse(draft);
      if (!parsed.ok) {
        setError(parsed.error);
        return false;
      }
      if (same(parsed.value, lastSaved.current)) {
        setError(null);
        return true;
      }
      try {
        await onChange(parsed.value);
        lastSaved.current = parsed.value;
        setError(null);
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      }
    },
    [parse, onChange],
  );

  const start = () => {
    original.current = value;
    lastSaved.current = value;
    const initial = format(value);
    textRef.current = initial;
    setTextState(initial);
    setError(null);
    setEditing(true);
  };

  const setText = (t: string) => {
    textRef.current = t;
    setTextState(t);
    clearTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (parse(t).ok) void save(t);
    }, debounceMs);
  };

  const commit = async () => {
    clearTimer();
    if (await save(textRef.current)) setEditing(false);
  };

  const cancel = () => {
    clearTimer();
    if (!same(lastSaved.current, original.current)) void onChange(original.current);
    setError(null);
    setEditing(false);
  };

  useEffect(() => {
    if (!editing) return;
    return pendingSaves.onFlush(() => {
      clearTimer();
      void pendingSaves.track(save(textRef.current));
    });
  }, [editing, save]);

  useEffect(() => clearTimer, []);

  return { editing, start, text, setText, error, commit, cancel };
}
