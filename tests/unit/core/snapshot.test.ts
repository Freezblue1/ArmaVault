import { describe, expect, it } from 'vitest';
import { planSnapshot } from '../../../src/core/snapshot';

const day = (d: string) => new Date(`${d}T10:00:00Z`);

describe('planSnapshot', () => {
  it('creates today’s snapshot when there is none', () => {
    expect(planSnapshot([], day('2026-12-02'))).toEqual({ create: 'armory-2026-12-02.db', remove: [] });
  });

  it('does nothing when today’s snapshot exists', () => {
    expect(planSnapshot(['armory-2026-12-02.db'], day('2026-12-02'))).toEqual({ create: null, remove: [] });
  });

  it('keeps the newest seven, removing the oldest', () => {
    const existing = ['01', '02', '03', '04', '05', '06', '07'].map((d) => `armory-2026-11-${d}.db`);
    expect(planSnapshot(existing, day('2026-12-02'))).toEqual({
      create: 'armory-2026-12-02.db',
      remove: ['armory-2026-11-01.db'],
    });
  });

  it('ignores files that are not daily snapshots', () => {
    const existing = ['notes.txt', 'armory-2026-11-01-pre-migration-v2.db'];
    expect(planSnapshot(existing, day('2026-12-02'))).toEqual({ create: 'armory-2026-12-02.db', remove: [] });
  });

  it('honours a custom keep count', () => {
    const existing = ['armory-2026-11-30.db', 'armory-2026-12-01.db'];
    expect(planSnapshot(existing, day('2026-12-02'), 2).remove).toEqual(['armory-2026-11-30.db']);
  });
});
