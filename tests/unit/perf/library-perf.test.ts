import { beforeAll, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { LibraryQuery } from '../../../src/core/search/query-types';

const run = process.env.PERF !== '0';
const N = 5000;

/** Deterministic pseudo-random numbers so the data set is the same every run. */
function rng(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

async function median(fn: () => Promise<unknown>, runs = 5): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)]!;
}

describe.runIf(run)('library performance at 5,000 cards', () => {
  let repos: Repositories;

  beforeAll(async () => {
    ({ repos } = await makeTestRepos());
    const r = rng();
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    const guns: string[] = [];
    for (let i = 0; i < 50; i++) {
      guns.push((await repos.cards.create({ typeKey: 'gun', name: `Gun ${i}`, data: { caliber: { v: (20 + Math.floor(r() * 130)) / 1000 } } })).id);
    }
    for (let i = 0; i < N; i++) {
      const entry = 1935 + Math.floor(r() * 55);
      await repos.cards.create({
        typeKey: 'tank',
        name: `${pick(['Tiger', 'Panther', 'Sherman', 'Centurion', 'Patton', 'Leopard'])} ${i}`,
        data: {
          nations: { v: [pick(['de_1933', 'su', 'us', 'gb'])] },
          role: { v: pick(['light', 'medium', 'heavy']) },
          service_entry: { v: { y: entry } },
          retirement: { v: { y: entry + 5 + Math.floor(r() * 25) } },
          main_guns: { v: [{ gun: { v: pick(guns) } }] },
          armor: { v: [{ zone: { v: 'hull_upper_front' }, thickness: { v: (20 + Math.floor(r() * 180)) / 1000 }, angle: { v: Math.floor(r() * 60) } }] },
          combat_weight: { v: 10000 + Math.floor(r() * 60000) },
          history: { v: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Vehicle number ${i} fought in many battles.` }] }] } },
        },
      });
    }
  }, 600_000);

  it('filters, sorts and returns the first page in under 100 ms', async () => {
    const q: LibraryQuery = {
      conditions: [
        { kind: 'type', anyOf: ['tank'] },
        { kind: 'choice', paths: ['nations'], anyOf: ['de_1933'] },
        { kind: 'choice', paths: ['role'], anyOf: ['medium'] },
        { kind: 'inService', from: 1942, to: 1944 },
        { kind: 'number', paths: ['main_guns.gun>caliber'], min: 0.075 },
      ],
      sort: { path: 'service_entry', dir: 'asc' },
    };
    const result = await repos.library.search(q, { limit: 100, offset: 0 }, ['service_entry', 'main_guns.gun>caliber']);
    expect(result.total).toBeGreaterThan(0);
    const ms = await median(() => repos.library.search(q, { limit: 100, offset: 0 }, ['service_entry', 'main_guns.gun>caliber']));
    expect(ms).toBeLessThan(100);
  });

  it('sorts the whole library by a numeric field quickly', async () => {
    const ms = await median(() => repos.library.search({ conditions: [], sort: { path: 'combat_weight', dir: 'desc' } }, { limit: 100, offset: 0 }));
    expect(ms).toBeLessThan(100);
  });

  it('answers quick search in under 100 ms', async () => {
    expect((await repos.library.quickSearch('tig')).length).toBeGreaterThan(0);
    const ms = await median(() => repos.library.quickSearch('tig'));
    expect(ms).toBeLessThan(100);
  });
});
