import type { RelationCategory, LineageDirection } from '../builtin/relation-types';
import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';
import { slug } from '../text';

export type RelationType = {
  id: string;
  key: string;
  label: string;
  inverseLabel: string | null;
  symmetric: boolean;
  category: RelationCategory;
  lineage: LineageDirection | null;
  isBuiltin: boolean;
};

/** A relation seen from one card, already worded for that side. */
export type RelationView = {
  id: string;
  typeKey: string;
  category: RelationCategory;
  label: string;
  otherId: string;
  otherName: string;
  otherTypeKey: string;
  note: string | null;
  direction: 'out' | 'in';
};

export type SharedPart = { part: 'gun' | 'engine'; partId: string; partName: string; cards: { id: string; name: string }[] };

export type LineageGraph = {
  nodes: { id: string; name: string; typeKey: string; dateKey: number | null; years: string; inScope: boolean }[];
  edges: { parent: string; child: string; typeKey: string }[];
  /** Set when a card's lineage was larger than the 300-card limit. */
  truncated?: boolean;
};

/** Links that count as "the same gun" or "the same engine". */
export const PART_PATHS = ['main_guns.gun', 'secondary_weapons.gun', 'guns.gun', 'defensive_guns.gun', 'engines.engine'];
export const MAX_NODES = 300;

/** "1943–1945", "1943–" (still in service) or "" from indexed date keys (YYYYMMDD). */
export function serviceYears(entry: number | null, retired: number | null): string {
  const a = entry === null ? null : Math.floor(entry / 10000);
  const b = retired === null ? null : Math.floor(retired / 10000);
  return a === null ? '' : b === null ? `${a}–` : a === b ? String(a) : `${a}–${b}`;
}

type TypeRow = {
  id: string; key: string; label: string; inverse_label: string | null; symmetric: number; category: string;
  lineage: string | null; is_builtin: number;
};

const toType = (r: TypeRow): RelationType => ({
  id: r.id, key: r.key, label: r.label, inverseLabel: r.inverse_label, symmetric: r.symmetric === 1,
  category: r.category as RelationCategory, lineage: r.lineage as LineageDirection | null, isBuiltin: r.is_builtin === 1,
});

export class RelationRepo {
  constructor(protected readonly db: SqlDriver, protected readonly ids: IdGen, protected readonly clock: Clock) {}

  async types(): Promise<RelationType[]> {
    const rows = await this.db.query<TypeRow>('SELECT * FROM relation_type WHERE deleted_at IS NULL ORDER BY sort_order, label');
    return rows.map(toType);
  }

  private async typeByKey(db: SqlDriver, key: string): Promise<RelationType> {
    const [r] = await db.query<TypeRow>('SELECT * FROM relation_type WHERE key = ? AND deleted_at IS NULL', [key]);
    if (!r) throw new Error(`Unknown relation type: ${key}`);
    return toType(r);
  }

  async createType(input: { label: string; inverseLabel?: string; symmetric: boolean; category?: 'rival' | 'shared' | 'together' | 'custom' }): Promise<RelationType> {
    const label = input.label.trim();
    const inverse = input.inverseLabel?.trim() || null;
    if (!label) throw new Error('A relation type needs a name');
    if (!input.symmetric && !inverse) throw new Error('Give the reverse wording, or mark it as reading the same both ways');
    return this.db.transaction(async (tx) => {
      const taken = new Set((await tx.query<{ key: string }>('SELECT key FROM relation_type')).map((r) => r.key));
      const base = `custom_${slug(label) || 'relation'}`;
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM relation_type');
      const id = this.ids();
      const now = this.clock();
      const category = input.category ?? 'custom';
      await tx.execute(
        `INSERT INTO relation_type (id, key, label, inverse_label, symmetric, category, lineage, is_builtin, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)`,
        [id, key, label, input.symmetric ? null : inverse, input.symmetric ? 1 : 0, category, next, now, now],
      );
      return { id, key, label, inverseLabel: input.symmetric ? null : inverse, symmetric: input.symmetric, category, lineage: null, isBuiltin: false };
    });
  }

  /** Live relations of a type (shown before deleting it). */
  async countForType(id: string): Promise<number> {
    const [r] = await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM relation WHERE relation_type_id = ? AND deleted_at IS NULL', [id]);
    return r?.n ?? 0;
  }

  /** Deletes a custom type and its relations; returns how many live relations went with it. */
  async deleteType(id: string): Promise<{ relations: number }> {
    return this.db.transaction(async (tx) => {
      const [t] = await tx.query<{ is_builtin: number }>('SELECT is_builtin FROM relation_type WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!t) throw new Error('Relation type not found');
      if (t.is_builtin === 1) throw new Error('Built-in relation types cannot be deleted');
      const now = this.clock();
      const r = await tx.execute('UPDATE relation SET deleted_at = ?, updated_at = ? WHERE relation_type_id = ? AND deleted_at IS NULL', [now, now, id]);
      await tx.execute('UPDATE relation_type SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
      return { relations: r.changes };
    });
  }

  /** Adds "from ‹label› to"; re-adding a removed relation revives it. Returns the relation id. */
  async add(input: { typeKey: string; fromId: string; toId: string; note?: string; isSample?: boolean }): Promise<string> {
    if (input.fromId === input.toId) throw new Error('A card cannot be related to itself');
    return this.db.transaction(async (tx) => {
      const type = await this.typeByKey(tx, input.typeKey);
      const params = type.symmetric
        ? [type.id, input.fromId, input.toId, input.toId, input.fromId]
        : [type.id, input.fromId, input.toId];
      const [existing] = await tx.query<{ id: string; deleted_at: string | null }>(
        type.symmetric
          ? `SELECT id, deleted_at FROM relation WHERE relation_type_id = ?
               AND ((from_card_id = ? AND to_card_id = ?) OR (from_card_id = ? AND to_card_id = ?))
             ORDER BY deleted_at IS NOT NULL LIMIT 1`
          : 'SELECT id, deleted_at FROM relation WHERE relation_type_id = ? AND from_card_id = ? AND to_card_id = ? ORDER BY deleted_at IS NOT NULL LIMIT 1',
        params,
      );
      const now = this.clock();
      const note = input.note?.trim() || null;
      if (existing && existing.deleted_at === null) throw new Error('These cards are already linked this way');
      if (existing) {
        await tx.execute('UPDATE relation SET deleted_at = NULL, note = ?, updated_at = ? WHERE id = ?', [note, now, existing.id]);
        return existing.id;
      }
      const id = this.ids();
      await tx.execute(
        `INSERT INTO relation (id, relation_type_id, from_card_id, to_card_id, note, created_at, updated_at, is_sample)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, type.id, input.fromId, input.toId, note, now, now, input.isSample ? 1 : 0],
      );
      return id;
    });
  }

  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.execute('UPDATE relation SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
  }

  async restore(id: string): Promise<void> {
    await this.db.execute('UPDATE relation SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), id]);
  }

  /** Other live vehicles that use the same gun or engine as this card (derived from card links). */
  async sharedParts(cardId: string): Promise<SharedPart[]> {
    const rows = await this.db.query<{ part_id: string; part_name: string; path: string; other_id: string; other_name: string }>(
      `SELECT DISTINCT mine.target_card_id AS part_id, p.name AS part_name, mine.field_path AS path, o.id AS other_id, o.name AS other_name
         FROM card_ref mine
         JOIN card p ON p.id = mine.target_card_id AND p.deleted_at IS NULL
         JOIN card_ref theirs ON theirs.target_card_id = mine.target_card_id AND theirs.card_id <> mine.card_id
         JOIN card o ON o.id = theirs.card_id AND o.deleted_at IS NULL
        WHERE mine.card_id = ?
          AND mine.field_path IN (${PART_PATHS.map(() => '?').join(', ')})
          AND theirs.field_path IN (${PART_PATHS.map(() => '?').join(', ')})
        ORDER BY p.name_fold, o.name_fold`,
      [cardId, ...PART_PATHS, ...PART_PATHS],
    );
    const out: SharedPart[] = [];
    for (const r of rows) {
      const part = r.path === 'engines.engine' ? 'engine' : 'gun';
      let entry = out.find((e) => e.partId === r.part_id);
      if (!entry) {
        entry = { part, partId: r.part_id, partName: r.part_name, cards: [] };
        out.push(entry);
      }
      if (!entry.cards.some((c) => c.id === r.other_id)) entry.cards.push({ id: r.other_id, name: r.other_name });
    }
    return out.sort((a, b) => (a.part === b.part ? 0 : a.part === 'gun' ? -1 : 1));
  }

  /** Lineage graph for a card (its whole connected lineage) or a family (members plus one link outside). */
  async lineage(scope: { familyKey: string } | { cardId: string }): Promise<LineageGraph> {
    const rows = await this.db.query<{ from_id: string; to_id: string; key: string; lineage: string }>(
      `SELECT r.from_card_id AS from_id, r.to_card_id AS to_id, t.key, t.lineage
         FROM relation r
         JOIN relation_type t ON t.id = r.relation_type_id AND t.deleted_at IS NULL AND t.lineage IS NOT NULL
         JOIN card f ON f.id = r.from_card_id AND f.deleted_at IS NULL
         JOIN card d ON d.id = r.to_card_id AND d.deleted_at IS NULL
        WHERE r.deleted_at IS NULL`,
    );
    const all = rows.map((r) => (r.lineage === 'from_is_parent'
      ? { parent: r.from_id, child: r.to_id, typeKey: r.key }
      : { parent: r.to_id, child: r.from_id, typeKey: r.key }));
    const neighbours = new Map<string, string[]>();
    for (const e of all) {
      neighbours.set(e.parent, [...(neighbours.get(e.parent) ?? []), e.child]);
      neighbours.set(e.child, [...(neighbours.get(e.child) ?? []), e.parent]);
    }

    let included: Map<string, boolean>; // id → in scope
    let truncated = false;
    if ('cardId' in scope) {
      included = new Map([[scope.cardId, true]]);
      let frontier = [scope.cardId];
      while (frontier.length && included.size < MAX_NODES) {
        const next: string[] = [];
        for (const id of frontier) {
          for (const n of neighbours.get(id) ?? []) {
            if (included.has(n)) continue;
            if (included.size >= MAX_NODES) {
              truncated = true;
              break;
            }
            included.set(n, true);
            next.push(n);
          }
        }
        frontier = next;
      }
    } else {
      const members = await this.db.query<{ id: string }>(
        `SELECT DISTINCT c.id FROM card_index ix JOIN card c ON c.id = ix.card_id AND c.deleted_at IS NULL
          WHERE ix.path = 'family' AND ix.key = ?`,
        [scope.familyKey],
      );
      included = new Map(members.map((m) => [m.id, true]));
      for (const m of members) for (const n of neighbours.get(m.id) ?? []) if (!included.has(n)) included.set(n, false);
    }

    const ids = [...included.keys()];
    if (!ids.length) return { nodes: [], edges: [] };
    const marks = ids.map(() => '?').join(', ');
    const info = await this.db.query<{ id: string; name: string; type_key: string; entry: number | null; proto: number | null; design: number | null; retired: number | null }>(
      `SELECT c.id, c.name, t.key AS type_key,
              (SELECT MIN(d_start) FROM card_index WHERE card_id = c.id AND path = 'service_entry') AS entry,
              (SELECT MIN(d_start) FROM card_index WHERE card_id = c.id AND path = 'first_prototype') AS proto,
              (SELECT MIN(d_start) FROM card_index WHERE card_id = c.id AND path = 'design_start') AS design,
              (SELECT MAX(d_end) FROM card_index WHERE card_id = c.id AND path = 'retirement') AS retired
         FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE c.id IN (${marks})`,
      ids,
    );
    const nodes = info.map((r) => ({
      id: r.id, name: r.name, typeKey: r.type_key, dateKey: r.entry ?? r.proto ?? r.design,
      years: serviceYears(r.entry, r.retired), inScope: included.get(r.id) ?? false,
    }));
    const edges = all.filter((e) => included.has(e.parent) && included.has(e.child));
    return truncated ? { nodes, edges, truncated } : { nodes, edges };
  }

  /** Live relations of a card whose other card is live too, worded from this card's side. */
  async forCard(cardId: string): Promise<RelationView[]> {
    const rows = await this.db.query<{
      id: string; note: string | null; from_id: string; key: string; label: string; inverse_label: string | null; category: string;
      other_id: string; other_name: string; other_type: string;
    }>(
      `SELECT r.id, r.note, r.from_card_id AS from_id, t.key, t.label, t.inverse_label, t.category,
              o.id AS other_id, o.name AS other_name, ot.key AS other_type
         FROM relation r
         JOIN relation_type t ON t.id = r.relation_type_id AND t.deleted_at IS NULL
         JOIN card f ON f.id = r.from_card_id AND f.deleted_at IS NULL
         JOIN card d ON d.id = r.to_card_id AND d.deleted_at IS NULL
         JOIN card o ON o.id = CASE WHEN r.from_card_id = ? THEN r.to_card_id ELSE r.from_card_id END
         JOIN card_type ot ON ot.id = o.card_type_id
        WHERE r.deleted_at IS NULL AND (r.from_card_id = ? OR r.to_card_id = ?)
        ORDER BY t.sort_order, o.name_fold`,
      [cardId, cardId, cardId],
    );
    return rows.map((r) => {
      const out = r.from_id === cardId;
      return {
        id: r.id, typeKey: r.key, category: r.category as RelationCategory,
        label: out || !r.inverse_label ? r.label : r.inverse_label,
        otherId: r.other_id, otherName: r.other_name, otherTypeKey: r.other_type, note: r.note, direction: out ? 'out' : 'in',
      };
    });
  }
}
