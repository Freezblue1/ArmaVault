import { describe, expect, it } from 'vitest';
import { collectCitations, mergeKeepingCites } from '../../../src/core/citations/cites';
import { makeTestRepos } from '../../helpers/test-db';

const c1 = { sourceId: 's1', page: '12' };
const c2 = { sourceId: 's2' };

describe('mergeKeepingCites', () => {
  it('keeps the previous citations when the new value says nothing about them', () => {
    expect(mergeKeepingCites({ v: 40, cites: [c1] }, { v: 45 })).toEqual({ v: 45, cites: [c1] });
    expect(mergeKeepingCites({ v: 40, approx: true, cites: [c1] }, { v: 45 })).toEqual({ v: 45, cites: [c1] });
  });

  it('replaces them when the new value carries cites, even an empty list', () => {
    expect(mergeKeepingCites({ v: 40, cites: [c1] }, { v: 45, cites: [c2] })).toEqual({ v: 45, cites: [c2] });
    expect(mergeKeepingCites({ v: 40, cites: [c1] }, { v: 45, cites: [] })).toEqual({ v: 45, cites: [] });
  });

  it('keeps citations of a cleared value', () => {
    expect(mergeKeepingCites({ v: 40, cites: [c1] }, undefined)).toEqual({ v: null, cites: [c1] });
    expect(mergeKeepingCites({ v: 40 }, undefined)).toBeUndefined();
    expect(mergeKeepingCites(undefined, { v: 1 })).toEqual({ v: 1 });
  });

  it('recurses into rows by id: edited cells keep cites, deleted rows lose them', () => {
    const prev = { v: [
      { _id: 'r1', thickness: { v: 80, cites: [c1] }, angle: { v: 10 } },
      { _id: 'r2', thickness: { v: 30, cites: [c2] } },
    ] };
    const next = { v: [{ _id: 'r1', thickness: { v: 85 }, angle: { v: 10 } }, { _id: 'r9', thickness: { v: 5 } }] };
    expect(mergeKeepingCites(prev, next)).toEqual({ v: [
      { _id: 'r1', thickness: { v: 85, cites: [c1] }, angle: { v: 10 } },
      { _id: 'r9', thickness: { v: 5 } },
    ] });
  });

  it('keeps a cleared cell that was cited, and recurses into nested rows', () => {
    const prev = { v: [{ _id: 'a1', name: { v: 'PzGr 39', cites: [c1] }, penetration: { v: [{ _id: 'p1', penetration: { v: 132, cites: [c2] } }] } }] };
    const next = { v: [{ _id: 'a1', penetration: { v: [{ _id: 'p1', penetration: { v: 138 } }] } }] };
    expect(mergeKeepingCites(prev, next)).toEqual({ v: [{
      _id: 'a1',
      penetration: { v: [{ _id: 'p1', penetration: { v: 138, cites: [c2] } }] },
      name: { v: null, cites: [c1] },
    }] });
  });
});

describe('collectCitations', () => {
  it('lists field, cell, nested cell and rich-text citations', async () => {
    const { repos } = await makeTestRepos();
    const tank = await repos.cardTypes.get('tank');
    const gun = await repos.cardTypes.get('gun');
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Built at Kassel', marks: [{ type: 'citation', attrs: { sourceId: 's3', page: '4' } }] },
    ] }] };
    const found = collectCitations(tank, {
      combat_weight: { v: 57, cites: [c1, c2] },
      armor: { v: [{ _id: 'r1', thickness: { v: 80, cites: [c1] } }] },
      history: { v: doc },
    });
    expect(found).toHaveLength(4);
    expect(found).toEqual(expect.arrayContaining([
      { path: 'combat_weight', rowKey: null, sourceId: 's1', location: 'field' },
      { path: 'combat_weight', rowKey: null, sourceId: 's2', location: 'field' },
      { path: 'armor.thickness', rowKey: 'armor:r1', sourceId: 's1', location: 'field' },
      { path: 'history', rowKey: null, sourceId: 's3', location: 'text' },
    ]));
    expect(collectCitations(gun, {
      ammunition: { v: [{ _id: 'a1', penetration: { v: [{ _id: 'p1', penetration: { v: 132, cites: [c2] } }] } }] },
    })).toEqual([{ path: 'ammunition.penetration.penetration', rowKey: 'ammunition:a1/penetration:p1', sourceId: 's2', location: 'field' }]);
  });
});
