import { describe, expect, it } from 'vitest';
import { buildIndexRows, type IndexRow, type TargetInfo } from '../../../src/core/search/index-builder';
import { builtinCardType } from '../../helpers/builtin-type';
import type { Card, CardData } from '../../../src/core/domain/types';

const card = (id: string, typeKey: string, name: string, data: CardData): Card => ({
  id, typeId: `type-${typeKey}`, typeKey, name, data, coverMediaId: null, isSample: false,
  createdAt: 'x', updatedAt: 'x', deletedAt: null,
});

const gun = card('g1', 'gun', '8.8 cm KwK 36', {
  caliber: { v: 0.088 },
  gun_type: { v: 'rifled' },
  ammunition: { v: [{ _id: 'am1', name: { v: 'PzGr. 39' }, penetration: { v: [{ _id: 'p1', distance: { v: 100 }, penetration: { v: 0.12 } }] } }] },
});
const kursk = card('k1', 'conflict', 'Battle of Kursk', {});
const bf = card('b1', 'aircraft', 'Bf 109 G-6', {});

const tiger = card('t1', 'tank', 'Tiger I', {
  alt_names: { v: ['Pz.Kpfw. VI Ausf. E'] },
  nickname: { v: 'Tiger' },
  nations: { v: ['de_1933'] },
  service_entry: { v: { y: 1942, m: 8 } },
  combat_weight: { v: 57000 },
  engines: { v: [{ _id: 'e1', power_each: { v: 514_849 }, count: { v: 1 } }] },
  armor: { v: [
    { _id: 'a1', zone: { v: 'hull_upper_front' }, thickness: { v: 0.1 }, angle: { v: 8 } },
    { _id: 'a2', zone: { v: 'turret_front' }, thickness: { v: 0.1 }, angle: { v: 0 } },
  ] },
  main_guns: { v: [{ _id: 'm1', gun: { v: 'g1' }, rounds: { v: 92 } }, { _id: 'm2', gun: { v: 'missing' } }] },
  engagements: { v: [{ _id: 'en1', conflict: { v: 'k1' }, outcome: { v: 'mixed' } }] },
  history: { v: { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Heavy tank, escorted by ' }, { type: 'mention', attrs: { id: 'b1', label: 'old' } },
  ] }] } },
  fire_control: { v: 'TZF 9b' },
});

const targets: Record<string, TargetInfo> = {
  g1: { type: builtinCardType('gun'), card: gun },
  k1: { type: builtinCardType('conflict'), card: kursk },
  b1: { type: builtinCardType('aircraft'), card: bf },
};
const resolve = (id: string) => targets[id];
const { index, fts } = buildIndexRows(builtinCardType('tank'), tiger, resolve);
const find = (path: string) => index.filter((r) => r.path === path);
const one = (path: string): IndexRow => {
  const rows = find(path);
  expect(rows, path).toHaveLength(1);
  return rows[0]!;
};

describe('buildIndexRows', () => {
  it('indexes choices, dates and numbers at top level', () => {
    expect(one('nations')).toMatchObject({ key: 'de_1933', rowKey: null });
    expect(one('service_entry')).toMatchObject({ dStart: 19420801, dEnd: 19420831 });
    expect(one('combat_weight').num).toBe(57000);
  });

  it('indexes computed values', () => {
    expect(one('power_to_weight').num).toBeCloseTo(9.032, 2);
  });

  it('gives values from the same row the same row key', () => {
    const zones = find('armor.zone');
    const eff = find('armor.effective');
    expect(zones).toHaveLength(2);
    const upper = zones.find((z) => z.key === 'hull_upper_front')!;
    expect(upper.rowKey).toBe('armor:a1');
    expect(eff.find((e) => e.rowKey === 'armor:a1')!.num).toBeCloseTo(0.10098, 5);
    expect(eff.find((e) => e.rowKey === 'armor:a2')!.num).toBeCloseTo(0.1, 5);
  });

  it('indexes references and copies the linked card’s values', () => {
    expect(find('main_guns.gun').map((r) => r.key).sort()).toEqual(['g1', 'missing']);
    expect(one('main_guns.gun>caliber')).toMatchObject({ num: 0.088, rowKey: 'main_guns:m1' });
    expect(one('main_guns.gun>gun_type').key).toBe('rifled');
    expect(one('main_guns.rounds')).toMatchObject({ num: 92, rowKey: 'main_guns:m1' });
  });

  it('keeps text out of the value index', () => {
    expect(find('fire_control')).toEqual([]);
    expect(find('nickname')).toEqual([]);
  });

  it('indexes nested rows with the innermost row key', () => {
    const g = buildIndexRows(builtinCardType('gun'), gun, () => undefined);
    const pen = g.index.filter((r) => r.path === 'ammunition.penetration.penetration');
    expect(pen).toEqual([expect.objectContaining({ num: 0.12, rowKey: 'ammunition.penetration:p1' })]);
  });

  it('builds full-text content', () => {
    expect(fts.name).toBe('Tiger I');
    expect(fts.designations).toContain('Pz.Kpfw. VI Ausf. E');
    expect(fts.designations).toContain('Tiger');
    expect(fts.body).toContain('Heavy tank, escorted by Bf 109 G-6');
    expect(fts.body).toContain('TZF 9b');
    expect(fts.body).toContain('8.8 cm KwK 36');
    expect(fts.body).toContain('Battle of Kursk');
  });
});
