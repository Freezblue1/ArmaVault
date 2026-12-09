import { beforeAll, describe, expect, it } from 'vitest';
import { WikiClient, referencedIds, type Article, type Entity } from '../../../src/core/wiki/client';
import { collectCandidates, importableKeys, type Candidate, type Found, type Labels } from '../../../src/core/wiki/candidates';
import { FixtureWebFetcher } from '../../../src/platform/node/fixture-web';
import { makeTestRepos, WIKI_FIXTURES } from '../../helpers/test-db';

const client = new WikiClient(new FixtureWebFetcher(WIKI_FIXTURES));
const keysOf: Record<string, Set<string>> = {};

async function collect(title: string, typeKey: string, drop: string[] = []) {
  const a = (await client.article(title)) as Article;
  const e: Entity | null = a.qid ? await client.entity(a.qid) : null;
  const labels: Labels = e ? await client.labels(referencedIds(e)) : new Map<string, { label: string; enwiki: string | null }>();
  const keys = new Set([...keysOf[typeKey]!].filter((k) => !drop.includes(k)));
  return collectCandidates(a, e, labels, keys);
}
const field = (found: Found[], key: string) => found.find((f) => f.fieldKey === key);
const nums = (f: Found | undefined) => f!.candidates.map((c) => (c as Extract<Candidate, { kind: 'number' }>).si);
const pick = (f: Found | undefined) => f!.candidates[f!.defaultIndex]!;

beforeAll(async () => {
  const { repos } = await makeTestRepos();
  for (const t of ['tank', 'aircraft', 'gun', 'engine', 'conflict']) {
    keysOf[t] = new Set((await repos.cardTypes.get(t)).groups.flatMap((g) => g.fields.map((f) => f.key)));
  }
});

describe('Tiger II (tank)', () => {
  let found: Found[];
  let also: { label: string; text: string }[];
  beforeAll(async () => ({ found, also } = await collect('Tiger II', 'tank')));

  it('offers both turret weights and Wikidata’s, defaulting to the last spec-box entry', () => {
    const w = field(found, 'combat_weight');
    expect(nums(w)).toEqual([68500, 69800, 68000]);
    expect(w!.defaultIndex).toBe(1);
  });

  it('reads dimensions and crew', () => {
    expect(nums(field(found, 'length_hull'))[0]).toBeCloseTo(7.38);
    expect(nums(field(found, 'length_gun'))[0]).toBeCloseTo(10.29);
    expect(nums(field(found, 'width'))[0]).toBeCloseTo(3.75);
    expect(nums(field(found, 'height'))[0]).toBeCloseTo(3.09);
    expect(nums(field(found, 'crew'))[0]).toBe(5);
  });

  it('prefers the maximum road speed and gives the off-road upper bound', () => {
    const road = field(found, 'speed_road');
    expect((pick(road) as { si: number }).si).toBeCloseTo(41.5 / 3.6);
    expect(nums(road).some((v) => Math.abs(v - 38 / 3.6) < 1e-9)).toBe(true);
    const off = pick(field(found, 'speed_offroad')) as { si: number; note: string };
    expect(off.si).toBeCloseTo(20 / 3.6);
    expect(off.note).toContain('(of 15–20)');
    expect(nums(field(found, 'range_road'))[0]).toBe(190000);
    expect(nums(field(found, 'range_offroad'))[0]).toBe(120000);
  });

  it('collapses the same figure from both sources and keeps the spec box first for counts', () => {
    const n = field(found, 'number_built');
    expect(nums(n)).toEqual([492, 493, 489]);
    expect(n!.defaultIndex).toBe(0);
  });

  it('takes dates and countries from Wikidata, retirement from the spec box', () => {
    expect(pick(field(found, 'service_entry'))).toMatchObject({ kind: 'date', date: { y: 1944 }, origin: 'wikidata' });
    expect(pick(field(found, 'retirement'))).toMatchObject({ kind: 'date', date: { y: 1945 }, origin: 'wikidata' });
    expect(pick(field(found, 'nations'))).toMatchObject({ kind: 'labels', labels: ['Nazi Germany'], origin: 'wikidata' });
    expect(field(found, 'manufacturers')!.candidates).toContainEqual(
      expect.objectContaining({ kind: 'labels', labels: ['Henschel & Son', 'Krupp'], origin: 'wikipedia' }),
    );
  });

  it('builds engine and gun rows from links', () => {
    const eng = pick(field(found, 'engines')) as Extract<Candidate, { kind: 'rows' }>;
    expect(eng.rows[0]!.link!.title).toBe('Maybach HL230');
    expect(eng.rows[0]!.count).toBe(1);
    expect(eng.rows[0]!.numbers.power_each).toBeCloseTo(700 * 735.49875);
    const main = pick(field(found, 'main_guns')) as Extract<Candidate, { kind: 'rows' }>;
    expect(main.rows[0]).toMatchObject({ link: { title: '8.8 cm KwK 43' }, count: 1 });
    const sec = pick(field(found, 'secondary_weapons')) as Extract<Candidate, { kind: 'rows' }>;
    expect(sec.rows.find((r) => r.link?.title === 'MG 34')?.count).toBe(2);
  });

  it('lists what it found but can’t place', () => {
    expect(also).toContainEqual({ label: 'Armour', text: '25–185 mm' });
  });

  it('skips fields the type doesn’t have', async () => {
    const { found: without } = await collect('Tiger II', 'tank', ['combat_weight']);
    expect(field(without, 'combat_weight')).toBeUndefined();
  });
});

describe('Bf 109 (aircraft)', () => {
  let found: Found[];
  beforeAll(async () => ({ found } = await collect('Messerschmitt Bf 109', 'aircraft')));

  it('reads the Aircraft specs template', () => {
    expect(nums(field(found, 'max_speed'))[0]).toBeCloseTo(530 / 3.6);
    expect(nums(field(found, 'wingspan'))[0]).toBeCloseTo(9.925);
    expect(nums(field(found, 'wing_area'))[0]).toBeCloseTo(16.05);
    expect(nums(field(found, 'empty_weight'))[0]).toBe(2247);
    expect(nums(field(found, 'mtow'))[0]).toBe(3400);
    expect(nums(field(found, 'ceiling'))[0]).toBe(12000);
    expect(nums(field(found, 'climb_rate'))[0]).toBeCloseTo(22.7);
    expect(nums(field(found, 'crew'))[0]).toBe(1);
  });

  it('reads first flight and introduction as dates', () => {
    expect(field(found, 'first_prototype')!.candidates).toContainEqual(expect.objectContaining({ date: { y: 1935, m: 5, d: 29 } }));
    expect(field(found, 'service_entry')!.candidates).toContainEqual(expect.objectContaining({ date: { y: 1937, m: 2 } }));
    expect(field(found, 'retirement')!.candidates).toContainEqual(expect.objectContaining({ date: { y: 1945, m: 5, d: 9 }, origin: 'wikipedia' }));
  });

  it('builds the engine row with its power', () => {
    const eng = field(found, 'engines')!.candidates.find((c) => c.origin === 'wikipedia') as Extract<Candidate, { kind: 'rows' }>;
    expect(eng.rows[0]!.link!.title).toBe('Daimler-Benz DB 605A-1');
    expect(eng.rows[0]!.count).toBe(1);
    expect(eng.rows[0]!.numbers.power_each).toBeCloseTo(1475 * 735.49875);
  });
});

describe('8.8 cm KwK 43 (gun)', () => {
  it('reads calibre, barrel and rate of fire', async () => {
    const { found } = await collect('8.8 cm KwK 43', 'gun');
    expect(nums(field(found, 'caliber'))[0]).toBeCloseTo(0.088);
    expect(nums(field(found, 'barrel_length'))[0]).toBeCloseTo(6.248);
    expect(nums(field(found, 'barrel_calibers'))[0]).toBe(71);
    expect(nums(field(found, 'rate_of_fire'))[0]).toBe(10);
  });
});

describe('DB 605 (engine) and Battle of Kursk (conflict)', () => {
  it('reads engine specs', async () => {
    const { found } = await collect('Daimler-Benz DB 605', 'engine');
    expect(nums(field(found, 'displacement'))[0]).toBeCloseTo(0.0357);
    expect(nums(field(found, 'dry_weight'))[0]).toBe(756);
    expect(nums(field(found, 'power'))[0]).toBeCloseTo(1324000);
  });

  it('reads conflict dates and result', async () => {
    const { found } = await collect('Battle of Kursk', 'conflict');
    expect(field(found, 'start')!.candidates).toContainEqual(expect.objectContaining({ date: { y: 1943, m: 7, d: 5 } }));
    expect(field(found, 'end')!.candidates).toContainEqual(expect.objectContaining({ date: { y: 1943, m: 8, d: 23 } }));
    expect(field(found, 'outcome_summary')!.candidates[0]).toMatchObject({ kind: 'text', text: 'Soviet victory' });
  });
});

describe('importableKeys', () => {
  it('names every field some mapping fills', () => {
    for (const k of ['nations', 'combat_weight', 'max_speed', 'caliber', 'engines', 'engagements']) expect(importableKeys().has(k)).toBe(true);
    expect(importableKeys().has('personal_notes')).toBe(false);
  });
});
