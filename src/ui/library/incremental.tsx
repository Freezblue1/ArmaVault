import { useEffect, useRef, useState, type RefObject } from 'react';

const STEP = 200;
const storageKey = (key: string) => `armory.shown.${key}`;

/**
 * Renders long result lists 200 at a time: more appear when the end comes into view (or when
 * "Show more" is pressed), keeping the page light at thousands of cards. How many are shown is
 * remembered per library view (`key`), so coming back from a card shows the same rows again.
 */
export function useIncremental(total: number, key: string) {
  const read = () => Math.max(STEP, Number(sessionStorage.getItem(storageKey(key)) ?? STEP) || STEP);
  const [state, setState] = useState(() => ({ key, shown: read() }));
  const shown = state.key === key ? state.shown : read();
  const sentinel = useRef<HTMLDivElement>(null);

  const setShown = (n: number) => {
    sessionStorage.setItem(storageKey(key), String(n));
    setState({ key, shown: n });
  };
  const more = () => setShown(Math.min(shown + STEP, Math.max(total, STEP)));

  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined' || shown >= total) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        sessionStorage.setItem(storageKey(key), String(shown + STEP));
        setState({ key, shown: shown + STEP });
      }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, total, key]);
  return { shown, more, sentinel };
}

export function ShowMore(props: { shown: number; total: number; more: () => void; sentinel: RefObject<HTMLDivElement | null> }) {
  if (props.shown >= props.total) return null;
  return (
    <div ref={props.sentinel} className="show-more">
      <button type="button" className="btn" onClick={props.more}>Show more ({props.total - props.shown} left)</button>
    </div>
  );
}
