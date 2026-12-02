import { describe, expect, it } from 'vitest';
import { FieldValueError, findField, normalizeValue } from '../../../src/core/fields/normalize';
import { extractRefs } from '../../../src/core/fields/refs';
import { computeCardValues, computeRowValue } from '../../../src/core/fields/compute';
import { builtinCardType } from '../../helpers/builtin-type';
import type { CardData, ColumnDef, Row } from '../../../src/core/domain/types';

const tank = builtinCardType('tank');
const gun = builtinCardType('gun');
let n = 0;
const ids = () => `id${++n}`;
const def = (key: string, type = tank): ColumnDef => findField(type, key)!;

describe('normalizeValue', () => {
  it('trims text and drops empty text', () => {
    expect(normalizeValue(def('nickname'), { v: '  Tiger  ' }, ids)).toEqual({ v: 'Tiger' });
    expect(normalizeValue(def('nickname'), { v: '   ' }, ids)).toBeUndefined();
  });

  it('cleans multi-text lists', () => {
    expect(normalizeValue(def('alt_names'), { v: [' Pz.Kpfw. VI ', '', 'Sd.Kfz. 181', 'Sd.Kfz. 181'] }, ids))
      .toEqual({ v: ['Pz.Kpfw. VI', 'Sd.Kfz. 181'] });
    expect(normalizeValue(def('alt_names'), { v: [] }, ids)).toBeUndefined();
  });

  it('keeps metadata on kept values', () => {
    expect(normalizeValue(def('number_built'), { v: 1347, approx: true }, ids)).toEqual({ v: 1347, approx: true });
  });

  it('rejects a number field given a string', () => {
    expect(() => normalizeValue(def('number_built'), { v: '75' }, ids)).toThrow(FieldValueError);
  });

  it('rejects numbers below the minimum', () => {
    expect(() => normalizeValue(def('combat_weight'), { v: -5 }, ids)).toThrow(FieldValueError);
  });

  it('validates fuzzy dates', () => {
    expect(normalizeValue(def('service_entry'), { v: { y: 1942, m: 8 } }, ids)).toEqual({ v: { y: 1942, m: 8 } });
    expect(() => normalizeValue(def('service_entry'), { v: { y: 1942, m: 2, d: 30 } }, ids)).toThrow(FieldValueError);
  });

  it('accepts single and multi choice keys', () => {
    expect(normalizeValue(def('family'), { v: 'tiger' }, ids)).toEqual({ v: 'tiger' });
    expect(normalizeValue(def('nations'), { v: ['de_1933'] }, ids)).toEqual({ v: ['de_1933'] });
    expect(() => normalizeValue(def('family'), { v: ['a', 'b'] }, ids)).toThrow(FieldValueError);
  });

  it('gives rows ids, normalizes cells and drops empty rows', () => {
    const out = normalizeValue(def('main_guns'), { v: [{ gun: { v: 'g1' } }, {}, { _id: 'keep', rounds: { v: 92 } }] }, ids);
    const rows = out!.v as Row[];
    expect(rows).toHaveLength(2);
    expect(rows[0]!._id).toMatch(/^id\d+$/);
    expect(rows[1]).toEqual({ _id: 'keep', rounds: { v: 92 } });
  });

  it('normalizes nested rows', () => {
    const out = normalizeValue(def('ammunition', gun), {
      v: [{ name: { v: ' PzGr. 39 ' }, penetration: { v: [{ distance: { v: 100 } }, {}] } }],
    }, ids);
    const ammo = (out!.v as Row[])[0]!;
    expect(ammo.name).toEqual({ v: 'PzGr. 39' });
    expect(((ammo.penetration as { v: Row[] }).v)).toHaveLength(1);
  });

  it('never stores computed values', () => {
    expect(normalizeValue(def('power_to_weight'), { v: 12 }, ids)).toBeUndefined();
  });

  it('drops an empty rich text document', () => {
    const empty = { type: 'doc', content: [{ type: 'paragraph' }] };
    expect(normalizeValue(def('history'), { v: empty }, ids)).toBeUndefined();
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Heavy' }] }] };
    expect(normalizeValue(def('history'), { v: doc }, ids)).toEqual({ v: doc });
  });
});

describe('extractRefs', () => {
  it('finds references inside rows, without row ids, deduplicated', () => {
    const data: CardData = {
      main_guns: { v: [{ _id: 'a', gun: { v: 'kwk36' } }, { _id: 'b', gun: { v: 'kwk36' } }, { _id: 'c', gun: { v: 'mg34' } }] },
      engines: { v: [{ _id: 'e', engine: { v: 'hl230' } }] },
      engagements: { v: [{ _id: 'k', conflict: { v: 'kursk' } }] },
    };
    expect(extractRefs(tank, data)).toEqual([
      { fieldPath: 'engagements.conflict', targetId: 'kursk' },
      { fieldPath: 'main_guns.gun', targetId: 'kwk36' },
      { fieldPath: 'main_guns.gun', targetId: 'mg34' },
      { fieldPath: 'engines.engine', targetId: 'hl230' },
    ]);
  });

  it('finds top-level references', () => {
    expect(extractRefs(builtinCardType('conflict'), { part_of: { v: 'ww2' } })).toEqual([{ fieldPath: 'part_of', targetId: 'ww2' }]);
  });
});

describe('computed values', () => {
  it('computes top-level values for a card', () => {
    const data: CardData = { engines: { v: [{ _id: 'e', power_each: { v: 514_850 }, count: { v: 1 } }] }, combat_weight: { v: 57_000 } };
    expect(computeCardValues(tank, data).power_to_weight).toBeCloseTo(9.032, 3);
  });

  it('returns null when inputs are missing', () => {
    expect(computeCardValues(tank, {}).power_to_weight).toBeNull();
  });

  it('computes a row value', () => {
    const armor = def('armor');
    const col = (armor.config as { columns: ColumnDef[] }).columns.find((c) => c.key === 'effective')!;
    expect(computeRowValue(col, { _id: 'r', thickness: { v: 0.1 }, angle: { v: 8 } }, {})).toBeCloseTo(0.10098, 5);
  });
});
