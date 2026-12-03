import { describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import type { LibraryQuery } from '../../../src/core/search/query-types';
import type { Repositories } from '../../../src/core/repo';
import type { CardData } from '../../../src/core/domain/types';
import { TIMELINE_LIMIT, type TimelineBar } from '../../../src/core/repo/timeline-repo';

const ALL: LibraryQuery = { conditions: [], sort: { path: 'name', dir: 'asc' } };

async function setup() {
  const made = await makeTestRepos({ clock: manualClock('2026-06-01T00:00:00.000Z') });
  return made;
}

const tank = (repos: Repositories, name: string, data: CardData) => repos.cards.create({ typeKey: 'tank', name, data }).then((c) => c.id);
const y = (yr: number, extra: Record<string, unknown> = {}) => ({ v: { y: yr, ...extra } });
const bars = (groups: { bars: TimelineBar[] }[]) => groups.flatMap((g) => g.bars);

describe('timeline bars', () => {
  it('turns service dates into bars with open and prototype ends', async () => {
    const { repos } = await setup();
    const tiger = await tank(repos, 'Tiger I', { service_entry: y(1942, { m: 8 }), retirement: y(1945) });
    const abrams = await tank(repos, 'Abrams', { service_entry: y(1980) });
    const leo = await tank(repos, 'Leopard 2', { service_entry: y(1979), retirement: y(2000), service_status: { v: 'in_service' } });
    const maus = await tank(repos, 'Maus', { first_prototype: y(1944), service_status: { v: 'prototype_only' } });
    const vk = await tank(repos, 'VK 45.02', { first_prototype: y(1943) });
    await tank(repos, 'Paper tank', { design_start: y(1944) });
    await tank(repos, 'Nothing', {});
    const r = await repos.timeline.bars(ALL, 'type');
    const by = (id: string) => bars(r.groups).find((b) => b.cardId === id)!;
    expect(by(tiger)).toMatchObject({ name: 'Tiger I', typeKey: 'tank', start: { y: 1942, m: 8 }, end: { y: 1945 }, openEnd: false, prototypeOnly: false, startApprox: false, endApprox: false });
    expect(by(abrams)).toMatchObject({ end: null, openEnd: true, prototypeOnly: false });
    expect(by(leo)).toMatchObject({ end: null, openEnd: true });
    expect(by(maus)).toMatchObject({ start: { y: 1944 }, prototypeOnly: true, openEnd: false, end: null });
    expect(by(vk)).toMatchObject({ start: { y: 1943 }, prototypeOnly: true });
    expect(bars(r.groups)).toHaveLength(5);
    expect(r.noDates).toBe(2);
    expect(r.capped).toBe(0);
    expect(r.span).toEqual({ from: 1942, to: 2027 });
  });

  it('never draws a bar ending before it starts', async () => {
    const { repos } = await setup();
    const odd = await tank(repos, 'Odd', { service_entry: y(1950, { m: 3 }), retirement: y(1948) });
    const r = await repos.timeline.bars(ALL, 'type');
    expect(bars(r.groups).find((b) => b.cardId === odd)).toMatchObject({ start: { y: 1950, m: 3 }, end: { y: 1950 }, openEnd: false });
  });

  it('marks approximate starts and ends', async () => {
    const { repos } = await setup();
    const id = await tank(repos, 'Fuzzy', { service_entry: y(1936, { approx: true }), retirement: y(1941, { approx: true }) });
    const exact = await tank(repos, 'Exact', { service_entry: y(1936), retirement: y(1941) });
    const r = await repos.timeline.bars(ALL, 'type');
    expect(bars(r.groups).find((b) => b.cardId === id)).toMatchObject({ startApprox: true, endApprox: true });
    expect(bars(r.groups).find((b) => b.cardId === exact)).toMatchObject({ startApprox: false, endApprox: false });
  });

  it('groups by nation with multi-nation cards in each group and Not set last', async () => {
    const { repos } = await setup();
    const shared = await tank(repos, 'Shared', { service_entry: y(1950), nations: { v: ['us', 'gb'] } });
    const late = await tank(repos, 'B late', { service_entry: y(1960), nations: { v: ['us'] } });
    const early = await tank(repos, 'A early', { service_entry: y(1940), nations: { v: ['us'] } });
    const same = await tank(repos, 'A same year', { service_entry: y(1960), nations: { v: ['us'] } });
    const none = await tank(repos, 'Stateless', { service_entry: y(1955) });
    const r = await repos.timeline.bars(ALL, 'nations');
    expect(r.groups.map((g) => [g.key, g.label])).toEqual([['gb', 'United Kingdom'], ['us', 'United States'], ['_none', 'Not set']]);
    expect(r.groups[0]!.bars.map((b) => b.cardId)).toEqual([shared]);
    expect(r.groups[1]!.bars.map((b) => b.cardId)).toEqual([early, shared, same, late]);
    expect(r.groups[1]!.bars.every((b) => b.groupKey === 'us')).toBe(true);
    expect(r.groups[2]!.bars.map((b) => b.cardId)).toEqual([none]);
  });

  it('groups by role using each type’s role labels, and by type name', async () => {
    const { repos } = await setup();
    await tank(repos, 'Sherman', { service_entry: y(1942), role: { v: 'medium' } });
    await repos.cards.create({ typeKey: 'aircraft', name: 'Spitfire', data: { service_entry: y(1938), role: { v: 'fighter' } } });
    const byRole = await repos.timeline.bars(ALL, 'role');
    expect(byRole.groups.map((g) => g.label)).toEqual(['Fighter', 'Medium']);
    const byType = await repos.timeline.bars(ALL, 'type');
    expect(byType.groups.map((g) => [g.key, g.label])).toEqual([['aircraft', 'Aircraft'], ['tank', 'Tank']]);
  });

  it('caps the rows and says how many were left out', async () => {
    const { repos, db } = await setup();
    expect(TIMELINE_LIMIT).toBe(5000);
    for (let i = 0; i < 4; i++) await tank(repos, `T${i}`, { service_entry: y(1940 + i) });
    const r = await repos.timeline.bars(ALL, 'type', 3);
    expect(bars(r.groups)).toHaveLength(3);
    expect(r.capped).toBe(1);
    void db;
  });
});

describe('timeline bands', () => {
  const conflict = (repos: Repositories, name: string, data: CardData) => repos.cards.create({ typeKey: 'conflict', name, data }).then((c) => c.id);

  it('shows the war list and the conflicts the shown vehicles fought in', async () => {
    const { repos } = await setup();
    const ww2 = await conflict(repos, 'World War II', { kind: { v: 'war' }, start: { v: { y: 1939, m: 9, d: 1 } }, end: { v: { y: 1945, m: 9, d: 2 } } });
    const hidden = await conflict(repos, 'Hidden war', { kind: { v: 'war' }, start: y(1960), timeline_band: { v: 'no' } });
    const cold = await conflict(repos, 'Endless war', { kind: { v: 'war' }, start: y(1990), timeline_band: { v: 'yes' } });
    const kursk = await conflict(repos, 'Battle of Kursk', { kind: { v: 'battle' }, start: { v: { y: 1943, m: 7 } }, end: { v: { y: 1943, m: 8 } } });
    const dateless = await conflict(repos, 'Mystery battle', { kind: { v: 'battle' } });
    const unfought = await conflict(repos, 'Unfought battle', { kind: { v: 'battle' }, start: y(1944) });
    await tank(repos, 'T-34', { service_entry: y(1940), engagements: { v: [
      { _id: 'a', conflict: { v: kursk } }, { _id: 'b', conflict: { v: dateless } }, { _id: 'c', conflict: { v: ww2 } },
    ] } });
    const r = await repos.timeline.bars(ALL, 'nations');
    expect(r.bands.map((b) => [b.conflictId, b.kind])).toEqual([[ww2, 'war'], [cold, 'war'], [kursk, 'other']]);
    expect(r.bands.find((b) => b.conflictId === cold)).toMatchObject({ name: 'Endless war', start: { y: 1990 }, end: null });
    expect(r.bands.find((b) => b.conflictId === ww2)).toMatchObject({ start: { y: 1939, m: 9, d: 1 }, end: { y: 1945, m: 9, d: 2 } });
    expect(r.bands.map((b) => b.conflictId)).not.toContain(hidden);
    expect(r.bands.map((b) => b.conflictId)).not.toContain(dateless);
    expect(r.bands.map((b) => b.conflictId)).not.toContain(unfought);
  });

  it('shows World War II and the Korean War on the samples, with Kursk as a lighter band', async () => {
    const { repos } = await setup();
    await repos.maintenance.loadSamples();
    const r = await repos.timeline.bars(ALL, 'nations');
    const names = (kind: string) => r.bands.filter((b) => b.kind === kind).map((b) => b.name);
    expect(names('war')).toEqual(['World War II', 'Korean War']);
    expect(names('other')).toEqual(expect.arrayContaining(['Battle of Kursk', 'Operation Overlord']));
    expect(r.groups.map((g) => g.label)).toEqual(expect.arrayContaining(['Germany (1933–45)', 'Soviet Union']));
    expect(r.groups.find((g) => g.label === 'Germany (1933–45)')!.bars.map((b) => b.name)).toContain('Panther Ausf. A');
  });
});
