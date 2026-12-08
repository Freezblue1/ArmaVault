import { beforeAll, describe, expect, it } from 'vitest';
import { makeTestDb } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { BUILTIN_CHOICE_LISTS, BUILTIN_GROUPS, BUILTIN_TYPES } from '../../../src/core/builtin';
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
    expect(rows.map((r) => r.key)).toEqual([
      'identity', 'origin', 'service', 'history', 'track_record', 'assessment',
      'tank_offense', 'tank_defense', 'tank_mobility', 'tank_crew_dims',
    ]);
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
