import { beforeAll, describe, expect, it } from 'vitest';
import { buildComparison, filterRows, type CompareInput, type ComparisonModel, type CompareRow } from '../../../src/core/compare/build';
import { DEFAULT_UNIT_PREFS, type UnitPrefs } from '../../../src/core/units/prefs';
import type { Card, CardData, CardType } from '../../../src/core/domain/types';
import type { FormatContext } from '../../../src/core/fields/format-value';
import { makeTestRepos } from '../../helpers/test-db';

let types: Record<string, CardType>;
let labels: Record<string, Record<string, string>>;

beforeAll(async () => {
  const { repos } = await makeTestRepos();
  types = {};
  for (const k of ['tank', 'aircraft', 'gun']) types[k] = await repos.cardTypes.get(k);
  labels = {};
  for (const list of ['armor_zones', 'ammo_types', 'gun_types']) {
    labels[list] = Object.fromEntries((await repos.choices.items(list)).map((i) => [i.key, i.label]));
  }
});

const NAMES: Record<string, string> = {
  g1: '8.8 cm KwK 36', g2: '76 mm F-34', g3: 'Empty gun', mg131: 'MG 131', mg151: 'MG 151/20', mg17: 'MG 17', mg81: 'MG 81Z',
};
const ctx = (units: UnitPrefs = DEFAULT_UNIT_PREFS): FormatContext => ({
  units,
  choiceLabel: (list, key) => labels[list]?.[key] ?? key,
  cardName: (id) => NAMES[id] ?? '?',
});

let seq = 0;
const card = (typeKey: string, name: string, data: CardData, id = `c${++seq}`): Card => ({
  id, typeId: typeKey, typeKey, name, data, coverMediaId: null, isSample: false,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null,
});
const rows = (...r: Record<string, unknown>[]) => ({ v: r.map((x, i) => ({ _id: `r${i}`, ...wrap(x) })) });
function wrap(x: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'object' && v !== null && 'v' in v ? v : { v }]));
}
const kgcm2 = (x: number) => x * 98066.5;

const tiger = () => card('tank', 'Tiger I', {
  armor: rows(
    { zone: 'hull_upper_front', thickness: 0.1, angle: 9 },
    { zone: 'turret_front', thickness: 0.1, angle: 0 },
    { zone: 'hull_side', thickness: 0.08, angle: 0 },
    { zone: 'hull_upper_front', thickness: 0.2, angle: 0 },
  ),
  ground_pressure: { v: kgcm2(0.9) },
  speed_road: { v: 40 / 3.6 },
  crew: { v: 5 },
  number_built: { v: 1347 },
  main_guns: rows({ gun: 'g1' }),
  history: { v: { type: 'doc', content: [] } },
}, 'tiger');
const t34 = () => card('tank', 'T-34', {
  armor: rows({ zone: 'turret_front', thickness: 0.052, angle: 0 }, { zone: 'hull_upper_front', thickness: 0.045, angle: 60 }),
  ground_pressure: { v: kgcm2(0.7) },
  speed_road: { v: 40 / 3.6 },
  crew: { v: 4 },
  main_guns: rows({ gun: 'g2' }),
}, 't34');
const kwk36 = () => card('gun', NAMES.g1!, {
  nations: { v: ['germany'] }, rating: { v: 8 }, caliber: { v: 0.088 },
  ammunition: rows(
    { ammo_type: 'apcbc', penetration: rows({ distance: 500, penetration: 0.11 }, { distance: 1000, penetration: 0.1 }) },
    { ammo_type: 'he', penetration: rows({ distance: 500, penetration: 0.015 }) },
  ),
}, 'g1');
const f34 = () => card('gun', NAMES.g2!, {
  caliber: { v: 0.0762 },
  ammunition: rows({ ammo_type: 'apbc', penetration: rows({ distance: 500, penetration: 0.069 }, { distance: 500, plate_angle: 30, penetration: 0.06 }) }),
}, 'g2');

function compare(cards: Card[], related: Card[] = [], units?: UnitPrefs): ComparisonModel {
  const input: CompareInput = { cards, types, related: Object.fromEntries(related.map((c) => [c.id, c])), ctx: ctx(units) };
  return buildComparison(input);
}
const allRows = (m: ComparisonModel) => m.sections.flatMap((s) => s.rows);
const row = (m: ComparisonModel, key: string): CompareRow => {
  const r = allRows(m).find((x) => x.key === key);
  if (!r) throw new Error(`no row ${key}; have ${allRows(m).map((x) => x.key).join(', ')}`);
  return r;
};
const best = (r: CompareRow) => r.cells.map((c) => c.best === true);

describe('buildComparison', () => {
  it('highlights the higher armor per zone and lines zones up by name', () => {
    const m = compare([tiger(), t34()]);
    const huf = row(m, 'armor.hull_upper_front');
    expect(huf.label).toBe('Hull upper front');
    expect(huf.cells[0]!.text).toBe('101.25 mm');
    expect(huf.cells[0]!.detail).toContain('100 mm');
    expect(huf.cells[0]!.detail).toMatch(/9\s?°/);
    expect(huf.cells[1]!.text).toBe('90.00 mm'); // effective armor is shown to 2 decimals, as on the card
    expect(best(huf)).toEqual([true, false]);
    expect(row(m, 'armor.hull_side').cells[1]!.text).toBeNull();
    expect(allRows(m).filter((r) => r.key.startsWith('armor.')).map((r) => r.key))
      .toEqual(['armor.hull_upper_front', 'armor.turret_front', 'armor.hull_side']);
  });

  it('uses the first row when a card repeats a zone', () => {
    const m = compare([tiger(), t34()]);
    expect(row(m, 'armor.hull_upper_front').cells[0]!.text).toBe('101.25 mm');
  });

  it('highlights lower ground pressure and all tied values, never a lone value', () => {
    const m = compare([tiger(), t34()]);
    expect(best(row(m, 'ground_pressure'))).toEqual([false, true]);
    expect(best(row(m, 'speed_road'))).toEqual([true, true]);
    expect(best(row(m, 'crew'))).toEqual([false, false]);
    expect(best(row(m, 'number_built'))).toEqual([false, false]);
  });

  it('follows the main gun and shows only its own groups', () => {
    const m = compare([tiger(), t34()], [kwk36(), f34()]);
    const sec = m.sections.find((s) => s.key === 'tank_s05_firepower.main_guns')!;
    expect(sec.label).toBe('Main guns');
    const order = m.sections.map((s) => s.key);
    expect(order.indexOf('tank_s05_firepower.main_guns')).toBe(order.indexOf('tank_s05_firepower') + 1);
    const name = row(m, 'main_guns>name');
    expect(name.label).toBe('Gun');
    expect(name.cells.map((c) => [c.text, c.linkId])).toEqual([[NAMES.g1, 'g1'], [NAMES.g2, 'g2']]);
    expect(best(row(m, 'main_guns>caliber'))).toEqual([true, false]);
    expect(sec.rows.some((r) => r.key.includes('nations') || r.key.includes('rating'))).toBe(false);
  });

  it('takes the best round per distance and keeps plate angles apart', () => {
    const m = compare([tiger(), t34()], [kwk36(), f34()]);
    const at500 = row(m, 'main_guns>ammunition@50000');
    expect(at500.label).toBe('Penetration at 500 m');
    expect(at500.cells.map((c) => c.text)).toEqual(['110 mm · APCBC', '69 mm · APBC']);
    expect(best(at500)).toEqual([true, false]);
    const angled = row(m, 'main_guns>ammunition@50000/3000');
    expect(angled.label).toBe('Penetration at 500 m, 30°');
    expect(angled.cells.map((c) => c.text)).toEqual([null, '60 mm · APBC']);
    expect(best(angled)).toEqual([false, false]);
    expect(row(m, 'main_guns>ammunition@100000').cells[0]!.text).toBe('100 mm · APCBC');
    const keys = allRows(m).filter((r) => r.key.startsWith('main_guns>ammunition@')).map((r) => r.key);
    expect(keys).toEqual(['main_guns>ammunition@50000', 'main_guns>ammunition@50000/3000', 'main_guns>ammunition@100000']);
    const imperial = compare([tiger(), t34()], [kwk36(), f34()], { system: 'imperial', overrides: {} });
    expect(row(imperial, 'main_guns>ammunition@50000').label).toBe('Penetration at 546.806649 yd');
  });

  it('compares guns directly with the same best-round rows', () => {
    const m = compare([kwk36(), f34()]);
    expect(row(m, 'ammunition@50000').cells.map((c) => c.text)).toEqual(['110 mm · APCBC', '69 mm · APBC']);
  });

  it('summarises rows without a rule', () => {
    const plane = card('aircraft', 'Fw 190', {
      guns: rows({ gun: 'mg131', count: 2 }, { gun: 'mg151', count: 1 }, { gun: 'mg17', count: 2 }, { gun: 'mg81', count: 1 }),
    });
    const m = compare([plane, card('aircraft', 'Empty plane', {})]);
    const guns = row(m, 'guns');
    expect(guns.cells[0]!.text).toBe('2 × MG 131, 1 × MG 151/20, 2 × MG 17 +1 more');
    expect(guns.cells[1]!.text).toBeNull();
    expect(best(guns)).toEqual([false, false]);
  });

  it('leaves out rich text and shows other types’ rows as dashes', () => {
    const plane = card('aircraft', 'Bf 109', { max_speed: { v: 640 / 3.6 }, service_entry: { v: { y: 1937 } } });
    const m = compare([tiger(), plane]);
    expect(allRows(m).some((r) => r.key === 'history')).toBe(false);
    expect(row(m, 'max_speed').cells[0]!.text).toBeNull();
    expect(row(m, 'max_speed').cells[1]!.text).toBe('640 km/h');
    expect(row(m, 'speed_road').cells[1]!.text).toBeNull();
    expect(row(m, 'service_entry').cells[1]!.text).toBe('1937');
  });

  it('lines a tank and an aircraft up by key', () => {
    const tank = card('tank', 'Tiger I', { nations: { v: ['de'] }, number_built: { v: 1347 }, rating: { v: 8 } });
    const plane = card('aircraft', 'Bf 109', { nations: { v: ['de'] }, number_built: { v: 33984 }, rating: { v: 7 } });
    const m = compare([tank, plane]);
    for (const key of ['nations', 'number_built', 'rating']) {
      expect(allRows(m).filter((r) => r.key === key), key).toHaveLength(1);
      expect(row(m, key).cells.every((c) => c.text !== null), key).toBe(true);
    }
    const home = (key: string) => m.sections.find((s) => s.rows.some((r) => r.key === key))!.label;
    expect(home('nations')).toBe('Identity and history');
    expect(home('rating')).toBe('Comparison and assessment');
  });

  it('lines up a custom type copied from the old Tank', () => {
    const specs = types.tank!.groups.find((g) => g.key === 'tank_s02_specs')!;
    const old = { ...specs, key: 'c_ship_crew', label: 'Crew and dimensions', copiedFrom: 'tank_crew_dims', isBuiltin: false,
      fields: specs.fields.filter((f) => f.key === 'crew') };
    types.ship = { ...types.tank!, key: 'ship', name: 'Ship', groups: [old] };
    try {
      const m = compare([card('tank', 'Tiger I', { crew: { v: 5 } }), card('ship', 'Old copy', { crew: { v: 4 } })]);
      expect(allRows(m).filter((r) => r.key === 'crew')).toHaveLength(1);
      expect(row(m, 'crew').cells.map((c) => c.text)).toEqual(['5', '4']);
    } finally {
      delete types.ship;
    }
  });

  it('copes with a missing or empty followed gun', () => {
    const lost = card('tank', 'Lost gun', { main_guns: rows({ gun: 'nope' }) });
    const empty = card('tank', 'Empty gun', { main_guns: rows({ gun: 'g3' }) });
    const m = compare([lost, empty], [card('gun', NAMES.g3!, {}, 'g3')]);
    const followed = allRows(m).filter((r) => r.key.startsWith('main_guns>'));
    expect(followed.length).toBeGreaterThan(0);
    for (const r of followed) expect(r.cells[0]!.text).toBeNull();
    expect(row(m, 'main_guns>name').cells[1]!.text).toBe(NAMES.g3);
    expect(followed.filter((r) => r.key.includes('ammunition@'))).toEqual([]);
  });
});

describe('filterRows', () => {
  const model: ComparisonModel = {
    sections: [
      { key: 'a', label: 'A', rows: [
        { key: 'empty', label: 'Empty', cells: [{ text: null }, { text: null }] },
        { key: 'same', label: 'Same', cells: [{ text: '4' }, { text: '4' }] },
        { key: 'diff', label: 'Diff', cells: [{ text: '4' }, { text: '5' }] },
        { key: 'one', label: 'One', cells: [{ text: '4' }, { text: null }] },
      ] },
      { key: 'b', label: 'B', rows: [{ key: 'empty2', label: 'Empty', cells: [{ text: null }, { text: null }] }] },
    ],
  };
  it('hides rows empty on every card, and sections left empty', () => {
    const m = filterRows(model, { hideEmpty: true, differencesOnly: false });
    expect(m.sections.map((s) => s.key)).toEqual(['a']);
    expect(m.sections[0]!.rows.map((r) => r.key)).toEqual(['same', 'diff', 'one']);
  });
  it('shows differences only', () => {
    const m = filterRows(model, { hideEmpty: false, differencesOnly: true });
    expect(m.sections[0]!.rows.map((r) => r.key)).toEqual(['empty', 'diff', 'one']);
  });
});

describe('owner-made types in comparisons', () => {
  let custom: Record<string, CardType>;
  beforeAll(async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Helicopter', namePlural: 'Helicopters', icon: 'helicopter', category: 'vehicle', startFrom: 'aircraft' });
    await repos.typeEdit.createType({ name: 'Gunship', namePlural: 'Gunships', icon: 'helicopter', category: 'vehicle', startFrom: 'helicopter' });
    custom = { ...types };
    for (const k of ['aircraft', 'helicopter', 'gunship']) custom[k] = await repos.cardTypes.get(k);
  });
  const run = (cards: Card[]) => buildComparison({ cards, types: custom, related: {}, ctx: ctx() });
  const speedRows = (m: ComparisonModel) => m.sections.flatMap((s) => s.rows.filter((r) => r.key === 'max_speed').map(() => s));

  it('lines up a copied section with its original', () => {
    const m = run([card('helicopter', 'Mi-24', { max_speed: { v: 335 / 3.6 } }), card('aircraft', 'Fw 190 A-8', { max_speed: { v: 650 / 3.6 } })]);
    expect(speedRows(m)).toHaveLength(1);
    const r = row(m, 'max_speed');
    expect(r.cells.every((c) => c.text !== null)).toBe(true);
    expect(best(r)).toEqual([false, true]);
  });

  it('lines up a copy of a copy with the original', () => {
    const m = run([card('gunship', 'AH-1', { max_speed: { v: 300 / 3.6 } }), card('aircraft', 'Bf 109', { max_speed: { v: 600 / 3.6 } })]);
    expect(speedRows(m)).toHaveLength(1);
    expect(best(row(m, 'max_speed'))).toEqual([false, true]);
  });
});
