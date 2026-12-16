/**
 * One-at-a-time section for work that must not overlap a backup: Delete forever, Empty Trash, Delete sample data and
 * media cleanup wait while a backup holds it (Round D design §5–6).
 */
export class ExclusiveLock {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => undefined);
    return next;
  }
}
