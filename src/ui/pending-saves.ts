const inFlight = new Set<Promise<unknown>>();
const flushers = new Set<() => void>();

/**
 * Tracks saves still in flight so the app can wait for them before closing, and lets editors
 * register a flusher that commits text typed but not yet saved.
 */
export const pendingSaves = {
  track<T>(p: Promise<T>): Promise<T> {
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p)).catch(() => undefined);
    return p;
  },
  /** Registers a callback that starts any debounced save immediately; returns an unregister function. */
  onFlush(fn: () => void): () => void {
    flushers.add(fn);
    return () => flushers.delete(fn);
  },
  async flush(): Promise<void> {
    for (const fn of [...flushers]) fn();
    await Promise.allSettled([...inFlight]);
  },
};
