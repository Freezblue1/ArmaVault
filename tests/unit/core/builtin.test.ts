import { beforeAll, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { BUILTIN_CHOICE_LISTS, BUILTIN_GROUPS, BUILTIN_TYPES } from '../../../src/core/builtin';
import { TANK, TANK_SECTION_KEYS } from '../../../src/core/builtin/types/tank';
import { LEGACY_DEFS, LEGACY_TANK } from '../../../src/core/builtin/legacy/tank-v1';
import { importableKeys } from '../../../src/core/wiki/candidates';
import { foldText } from '../../../src/core/text';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import type { SqlDriver } from '../../../src/core/db/driver';
import {
  isComputedConfig, isReferenceConfig, isRowsConfig, type ChoiceConfig, type ColumnDef,
} from '../../../src/core/domain/types';

const TYPE_KEYS = ['tank', 'aircraft', 'gun', 'engine', 'conflict'];

/** All fields of a type, flattened from its groups in order. */
function fieldsOf(typeKey: string): ColumnDef[] {
  const type = BUILTIN_TYPES.find((t) => t.key === typeKey)!;
  return type.groups.flatMap((g) => BUILTIN_GROUPS.find((x) => x.key === g)!.fields);
}

function* walk(cols: ColumnDef[]): Generator<{ col: ColumnDef; siblings: ColumnDef[] }> {
  for (const col of cols) {
    yield { col, siblings: cols };
    if (isRowsConfig(col.config)) yield* walk(col.config.columns);
  }
}

describe('built-in definitions', () => {
  it('defines the five built-in types', () => {
    expect(BUILTIN_TYPES.map((t) => t.key).sort()).toEqual([...TYPE_KEYS].sort());
  });

  it('every group a type lists exists', () => {
    for (const t of BUILTIN_TYPES) {
      for (const g of t.groups) expect(BUILTIN_GROUPS.some((x) => x.key === g), `${t.key}→${g}`).toBe(true);
    }
  });

  it('field keys are unique within each type', () => {
    for (const key of TYPE_KEYS) {
      const keys = fieldsOf(key).map((f) => f.key);
      expect(new Set(keys).size, key).toBe(keys.length);
    }
  });

  it('every choice field points at an existing list', () => {
    const lists = new Set(BUILTIN_CHOICE_LISTS.map((l) => l.key));
    for (const typeKey of TYPE_KEYS) {
      for (const { col } of walk(fieldsOf(typeKey))) {
        if (col.kind !== 'choice') continue;
        const cfg = col.config as ChoiceConfig;
        const list = cfg.listByType === 'roles' ? `roles_${typeKey}` : cfg.list;
        expect(list && lists.has(list), `${typeKey}.${col.key} → ${list}`).toBe(true);
      }
    }
  });

  it('every reference field targets existing types', () => {
    for (const typeKey of TYPE_KEYS) {
      for (const { col } of walk(fieldsOf(typeKey))) {
        if (col.kind !== 'reference' || !isReferenceConfig(col.config)) continue;
        for (const target of col.config.targetTypes) expect(TYPE_KEYS, `${typeKey}.${col.key}`).toContain(target);
      }
    }
  });

  it('every computed input resolves within its type or row', () => {
    for (const typeKey of TYPE_KEYS) {
      const top = fieldsOf(typeKey);
      for (const { col, siblings } of walk(top)) {
        if (!isComputedConfig(col.config)) continue;
        for (const ref of Object.values(col.config.inputs)) {
          const scope = siblings === top ? top : siblings;
          expect(scope.some((f) => f.key === ref), `${typeKey}.${col.key} input ${ref}`).toBe(true);
        }
      }
    }
  });

  it('pins the keys later phases rely on', () => {
    const tank = fieldsOf('tank').map((f) => f.key);
    for (const k of ['nations', 'family', 'role', 'service_entry', 'retirement', 'main_guns', 'armor', 'engines', 'combat_weight', 'power_to_weight', 'engagements'])
      expect(tank).toContain(k);
    const aircraft = fieldsOf('aircraft').map((f) => f.key);
    for (const k of ['guns', 'ordnance', 'engines', 'loaded_weight', 'wing_area', 'wing_loading', 'thrust_to_weight'])
      expect(aircraft).toContain(k);
    expect(fieldsOf('gun').map((f) => f.key)).toContain('caliber');
  });
});

/** A column by dotted path inside a type, e.g. col('gun', 'ammunition.penetration.distance'). */
function col(typeKey: string, path: string): ColumnDef {
  let cols = fieldsOf(typeKey);
  let found: ColumnDef | undefined;
  for (const key of path.split('.')) {
    found = cols.find((c) => c.key === key);
    if (!found) throw new Error(`${typeKey}: no ${path}`);
    cols = isRowsConfig(found.config) ? found.config.columns : [];
  }
  return found!;
}

describe('units of built-in fields', () => {
  it('gives velocity, climb rate and penetration distance their own units', () => {
    expect(col('gun', 'ammunition.muzzle_velocity').config).toMatchObject({ quantity: 'velocity', unit: { metric: 'm_s', imperial: 'ft_s' } });
    expect(col('aircraft', 'climb_rate').config).toMatchObject({ quantity: 'climb_rate', unit: { metric: 'm_s', imperial: 'ft_min' } });
    expect(col('gun', 'ammunition.penetration.distance').config).toMatchObject({ quantity: 'length', unit: { metric: 'm', imperial: 'yd' } });
    expect(col('tank', 'speed_road').config).toMatchObject({ quantity: 'speed', unit: { metric: 'km_h', imperial: 'mph' } });
  });
});

describe('comparison rules', () => {
  const rulesOf = (typeKey: string, path: string) => col(typeKey, path).config as { better?: string; compare?: unknown };

  it('lines armor up by zone, follows the main gun and takes the best round per distance', () => {
    expect(rulesOf('tank', 'armor').compare).toEqual({ match: 'zone', value: 'effective', detail: ['thickness', 'angle'] });
    expect(rulesOf('tank', 'main_guns').compare).toEqual({ follow: 'gun' });
    expect(rulesOf('gun', 'ammunition').compare)
      .toEqual({ best: { rows: 'penetration', by: ['distance', 'plate_angle'], value: 'penetration', label: 'ammo_type' } });
  });

  it('marks which way is better', () => {
    const higher: [string, string][] = [
      ['tank', 'rating'], ['tank', 'ammo_stowage'], ['tank', 'power_to_weight'], ['tank', 'speed_road'], ['tank', 'speed_offroad'],
      ['tank', 'range_road'], ['tank', 'range_offroad'], ['tank', 'armor.thickness'], ['tank', 'armor.effective'],
      ['tank', 'armor.rhae_ke'], ['tank', 'armor.rhae_ce'],
      ['aircraft', 'max_payload'], ['aircraft', 'hardpoints'], ['aircraft', 'max_speed'], ['aircraft', 'ceiling'], ['aircraft', 'range'],
      ['aircraft', 'ferry_range'], ['aircraft', 'combat_radius'], ['aircraft', 'climb_rate'], ['aircraft', 'thrust_to_weight'],
      ['aircraft', 'power_to_weight'],
      ['gun', 'caliber'], ['gun', 'barrel_calibers'], ['gun', 'rate_of_fire'], ['gun', 'ammunition.muzzle_velocity'],
      ['gun', 'ammunition.penetration.penetration'],
      ['engine', 'power'], ['engine', 'thrust_dry'], ['engine', 'thrust_ab'],
    ];
    for (const [t, p] of higher) expect(rulesOf(t, p).better, `${t}.${p}`).toBe('higher');
    expect(rulesOf('tank', 'ground_pressure').better).toBe('lower');
    expect(rulesOf('aircraft', 'wing_loading').better).toBe('lower');
    for (const [t, p] of [['tank', 'combat_weight'], ['tank', 'crew'], ['aircraft', 'mtow'], ['tank', 'armor.angle'], ['tank', 'number_built']] as const) {
      expect(rulesOf(t, p).better, `${t}.${p}`).toBeUndefined();
    }
  });
});

describe('installBuiltins', () => {
  let db: SqlDriver;
  beforeAll(async () => {
    db = await makeTestDb();
  });

  const count = async (table: string) =>
    (await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n;

  it('creates the library tables', async () => {
    const rows = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name");
    const names = rows.map((r) => r.name);
    for (const t of ['card_index', 'card_fts', 'tag', 'card_tag', 'collection', 'collection_card', 'smart_collection']) {
      expect(names).toContain(t);
    }
  });

  it('installs all five types', async () => {
    const rows = await db.query<{ key: string }>('SELECT key FROM card_type ORDER BY sort_order');
    expect(rows.map((r) => r.key)).toEqual(TYPE_KEYS);
  });

  it('attaches tank groups in order', async () => {
    const rows = await db.query<{ key: string }>(
      `SELECT g.key FROM card_type_group ctg
         JOIN card_type t ON t.id = ctg.card_type_id
         JOIN field_group g ON g.id = ctg.field_group_id
        WHERE t.key = 'tank' ORDER BY ctg.sort_order`,
    );
    expect(rows.map((r) => r.key)).toEqual([...TANK_SECTION_KEYS]);
  });

  it('is idempotent', async () => {
    const before = await Promise.all(['card_type', 'field_group', 'card_type_group', 'field_def', 'choice_list', 'choice_item'].map(count));
    await installBuiltins(db, defaultIdGen, defaultClock);
    const after = await Promise.all(['card_type', 'field_group', 'card_type_group', 'field_def', 'choice_list', 'choice_item'].map(count));
    expect(after).toEqual(before);
  });

  it('preserves user edits to built-in field labels', async () => {
    await db.execute("UPDATE field_def SET label = 'Gun(s)' WHERE key = 'main_guns'");
    await installBuiltins(db, defaultIdGen, defaultClock);
    const [row] = await db.query<{ label: string }>("SELECT label FROM field_def WHERE key = 'main_guns'");
    expect(row!.label).toBe('Gun(s)');
  });

  it('keeps user-added choice items', async () => {
    await db.execute(
      `INSERT INTO choice_item (id, choice_list_id, key, label, sort_order, created_at, updated_at)
       SELECT 'u1', id, 'henschel', 'Henschel', 0, 'x', 'x' FROM choice_list WHERE key = 'manufacturers'`,
    );
    await installBuiltins(db, defaultIdGen, defaultClock);
    expect(await db.query("SELECT id FROM choice_item WHERE id = 'u1'")).toHaveLength(1);
  });
});

describe('the Tank template (twelve sections)', () => {
  const LABELS = [
    'Identity and history', 'Basic specs', 'Mobility', 'Armor', 'Firepower', 'Crew and ergonomics', 'Combat record',
    'Variants and derivatives', 'Operators and exports', 'Modernizations and conversions', 'Comparison and assessment',
    'Legacy and preservation',
  ];
  const sections = () => TANK.groups.map((g) => BUILTIN_GROUPS.find((x) => x.key === g)!);
  const keys = () => new Set(fieldsOf('tank').map((f) => f.key));

  it('gives Tank the owner’s twelve sections in order', () => {
    expect(TANK.groups).toEqual([...TANK_SECTION_KEYS]);
    expect(sections().map((g) => g.label)).toEqual(LABELS);
  });

  it('keeps every field key Tank had', () => {
    const old = LEGACY_TANK.groups.flatMap((g) => LEGACY_DEFS.groups.find((x) => x.key === g)!.fields.map((f) => f.key));
    expect(old.length).toBeGreaterThan(40);
    for (const k of old) expect(keys().has(k), k).toBe(true);
  });

  it('adds the new fields', () => {
    for (const k of [
      'production_start', 'production_end', 'unit_cost', 'production', 'crew_positions', 'empty_weight', 'ground_clearance',
      'gears_forward', 'gears_reverse', 'steering', 'fuel_capacity', 'fuel_consumption', 'track_width', 'road_wheels', 'gradient',
      'side_slope', 'trench', 'vertical_step', 'fording', 'fording_snorkel', 'turning_radius', 'pivot_steer', 'amphibious',
      'air_transportable', 'engine_change_time', 'weak_points', 'fire_suppression', 'loading', 'reload_time', 'practical_rof',
      'elevation', 'depression', 'traverse_drive', 'traverse_time', 'rangefinder', 'night_vision', 'radio', 'ammo_storage',
      'ammo_location', 'variants', 'upgrades', 'survivors',
    ]) expect(keys().has(k), k).toBe(true);
    for (const k of ['fuel', 'ammo_load', 'rate_of_fire']) expect(keys().has(k), k).toBe(false);
  });

  it('ends every section with its notes box', () => {
    for (const g of sections()) {
      const last = g.fields[g.fields.length - 1]!;
      expect(last.kind, g.key).toBe('rich_text');
      expect(last.label).toBe(`${g.label} notes`);
      expect((last.config as { placeholder?: string }).placeholder ?? '').not.toBe('');
    }
  });

  it('labels are unique on Tank', () => {
    const labels = fieldsOf('tank').map((f) => foldText(f.label));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('engines rows gain net power and torque; operators gain quantity and acquired', () => {
    const cols = (k: string) => {
      const f = fieldsOf('tank').find((x) => x.key === k)!;
      return isRowsConfig(f.config) ? f.config.columns.map((c) => c.key) : [];
    };
    expect(cols('engines')).toEqual(expect.arrayContaining(['engine', 'count', 'power_each', 'power_net', 'torque']));
    expect(cols('operators')).toEqual(expect.arrayContaining(['nation', 'from', 'to', 'quantity', 'acquired', 'notes']));
  });

  it('Wikipedia import still fills Tank', () => {
    const importable = importableKeys();
    for (const k of [
      'crew', 'combat_weight', 'length_hull', 'length_gun', 'width', 'height', 'speed_road', 'speed_offroad', 'range_road',
      'range_offroad', 'engines', 'main_guns', 'secondary_weapons', 'suspension', 'transmission', 'number_built', 'nations',
    ]) expect(importable.has(k) && keys().has(k), k).toBe(true);
    expect(importable.has('practical_rof')).toBe(false);
  });

  it('Aircraft still shows the shared sections', () => {
    expect(BUILTIN_TYPES.find((t) => t.key === 'aircraft')!.groups.slice(0, 6))
      .toEqual(['identity', 'origin', 'service', 'history', 'track_record', 'assessment']);
  });
});
