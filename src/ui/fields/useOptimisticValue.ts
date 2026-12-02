import { useReducer, useRef } from 'react';
import type { FieldValue } from '../../core/domain/types';
import { pendingSaves } from '../pending-saves';

/**
 * For editors that save a whole value built from the current one (rows, multi-choice, lists).
 * Each change is computed from the latest value, including changes still being saved, shown
 * immediately, and saved in order, so a quick second action never overwrites the first with a
 * stale copy. A new value from outside is adopted only when it actually changes and nothing of
 * ours is in flight; a failed save falls back to the last value from outside.
 */
export function useOptimisticValue(value: FieldValue | undefined, onChange: (v: FieldValue | undefined) => Promise<void>) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(value);
  const seen = useRef(value);
  const inFlight = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  if (value !== seen.current) {
    seen.current = value;
    if (inFlight.current === 0) latest.current = value;
  }

  const update = (fn: (current: FieldValue | undefined) => FieldValue | undefined): Promise<void> => {
    const next = fn(latest.current);
    latest.current = next;
    inFlight.current += 1;
    rerender();
    const run = chain.current.then(() => onChange(next));
    chain.current = run.catch(() => undefined);
    return pendingSaves.track(
      run.then(
        () => {
          inFlight.current -= 1;
        },
        (err: unknown) => {
          inFlight.current -= 1;
          if (inFlight.current === 0) {
            latest.current = seen.current;
            rerender();
          }
          throw err;
        },
      ),
    );
  };

  return { current: latest.current, update };
}
