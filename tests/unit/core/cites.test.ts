import { describe, expect, it } from 'vitest';
import { citationNumbers, collectCitations, mergeKeepingCites, textCiteKey, textCitationRuns } from '../../../src/core/citations/cites';
import { makeTestRepos } from '../../helpers/test-db';

const c1 = { sourceId: 's1', page: '12' };
const c2 = { sourceId: 's2' };

describe('mergeKeepingCites', () => {
  const imported = { from: 'wikipedia' as const, ref: 'Tiger II@1', at: '2026-12-09T00:00:00.000Z' };
  it('drops the import marker when the owner changes the value, keeping citations', () => {
    expect(mergeKeepingCites({ v: 5, imported, cites: [c1] }, { v: 6 })).toEqual({ v: 6, cites: [c1] });
    expect(mergeKeepingCites({ v: 5, imported, cites: [c1] }, { v: 6, imported })).toEqual({ v: 6, cites: [c1] });
  });

  it('keeps the import marker when the value is unchanged', () => {
    expect(mergeKeepingCites({ v: 5, imported, cites: [c1] }, { v: 5 })).toEqual({ v: 5, imported, cites: [c1] });
    expect(mergeKeepingCites({ v: { y: 1944 }, imported }, { v: { y: 1944 }, approx: true })).toEqual({ v: { y: 1944 }, approx: true, imported });
  });

  it('applies the same rule to table cells', () => {
    const prev = { v: [{ _id: 'r1', count: { v: 2, imported }, rounds: { v: 80, imported } }] };
    const next = { v: [{ _id: 'r1', count: { v: 2 }, rounds: { v: 86 } }] };
    expect(mergeKeepingCites(prev, next)).toEqual({ v: [{ _id: 'r1', count: { v: 2, imported }, rounds: { v: 86 } }] });
  });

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

describe('marker numbers', () => {
  it('numbers citations in reading order: fields, rows and cells, then text', async () => {
    const { repos } = await makeTestRepos();
    const tank = await repos.cardTypes.get('tank');
    const mark = (sourceId: string) => [{ type: 'citation', attrs: { sourceId } }];
    const history = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Built ', marks: mark('s1') },
      { type: 'text', text: 'at Kassel', marks: [...mark('s1'), { type: 'bold' }] }, // same citation: one run
      { type: 'text', text: ' and ' },
      { type: 'text', text: 'Henschel', marks: mark('s2') },
    ] }] };
    const data = {
      history: { v: history },
      combat_weight: { v: 57, cites: [c1, c2] },
      armor: { v: [{ _id: 'r1', zone: { v: 'x' }, thickness: { v: 80, cites: [c1] } }, { _id: 'r2', thickness: { v: 30, cites: [c2] } }] },
    };
    const n = citationNumbers(tank, data);
    // Reading order follows the sections: History notes (1), then Basic specs, then Armor.
    expect(n.get(textCiteKey('history'))).toBe(1);
    expect(n.get('f:combat_weight')).toBe(3);
    expect(n.get('c:armor|r1|thickness')).toBe(5);
    expect(n.get('c:armor|r2|thickness')).toBe(6);
    expect(textCitationRuns(history)).toEqual([{ sourceId: 's1' }, { sourceId: 's2' }]);
    expect(collectCitations(tank, data).filter((c) => c.location === 'text')).toHaveLength(2);
  });
});
