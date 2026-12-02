import { useEffect, useRef, useState, type RefObject } from 'react';

const STEP = 200;

/**
 * Renders long result lists 200 at a time: more appear when the end comes into view (or when
 * "Show more" is pressed), keeping the page light at thousands of cards.
 */
export function useIncremental(total: number) {
  const [shown, setShown] = useState(STEP);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = () => setShown((s) => Math.min(s + STEP, Math.max(total, STEP)));
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined' || shown >= total) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown((s) => s + STEP);
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, total]);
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
