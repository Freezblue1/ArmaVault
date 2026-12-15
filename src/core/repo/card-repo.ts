import type { SqlDriver, SqlValue } from '../db/driver';
import {
  isRowsConfig, type Card, type CardCategory, type CardCover, type CoverLookup, type CardData, type CardSummary, type CardType, type ColumnDef,
  type Citation, type FieldValue, type Row,
} from '../domain/types';
import { mergeKeepingCites, type CitePath } from '../citations/cites';
import { FieldValueError, findField, normalizeValue } from '../fields/normalize';
import { reindexReferrers, writeCardIndex } from '../search/index-store';
import type { Clock, IdGen } from '../ids';
import { foldText } from '../text';
import type { CardTypeRepo } from './card-type-repo';

export type RefLink = {
  cardId: string;
  cardName: string;
  cardTypeKey: string;
  fieldPath: string;
  fieldLabel: string;
  targetId: string;
  targetName: string;
  targetTypeKey: string;
  targetDeleted: boolean;
};

export type ListCardsOptions = {
  typeKeys?: string[];
  category?: CardCategory;
  nameQuery?: string;
  includeDeleted?: boolean;
  limit?: number;
};

type CardRow = {
  id: string; card_type_id: string; type_key: string; name: string; data: string; cover_media_id: string | null;
  is_sample: number; created_at: string; updated_at: string; deleted_at: string | null;
};

const CARD_SELECT = `SELECT c.id, c.card_type_id, t.key AS type_key, c.name, c.data, c.cover_media_id, c.is_sample,
  c.created_at, c.updated_at, c.deleted_at FROM card c JOIN card_type t ON t.id = c.card_type_id`;

const toCard = (r: CardRow): Card => ({
  id: r.id, typeId: r.card_type_id, typeKey: r.type_key, name: r.name, data: JSON.parse(r.data) as CardData,
  coverMediaId: r.cover_media_id, isSample: r.is_sample === 1, createdAt: r.created_at, updatedAt: r.updated_at,
  deletedAt: r.deleted_at,
});

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** "main_guns.gun" → "Main guns › Gun", using labels from the type's field definitions. */
export function fieldPathLabel(type: CardType, path: string): string {
  const parts = path.split('.');
  const labels: string[] = [];
  let cols: ColumnDef[] = type.groups.flatMap((g) => g.fields);
  for (const part of parts) {
    const col = cols.find((c) => c.key === part);
    labels.push(col?.label ?? part);
    cols = col && isRowsConfig(col.config) ? col.config.columns : [];
  }
  return labels.join(' › ');
}

export class CardRepo {
  constructor(
    private readonly db: SqlDriver,
    private readonly types: CardTypeRepo,
    private readonly ids: IdGen,
    private readonly clock: Clock,
    private readonly covers: CoverLookup = () => Promise.resolve(new Map<string, CardCover>()),
  ) {}

  private defaultName(type: CardType): string {
    return `Untitled ${type.name}`;
  }

  private normalizeData(type: CardType, data: CardData): CardData {
    const out: CardData = {};
    for (const [key, value] of Object.entries(data)) {
      const def = findField(type, key);
      if (!def) throw new FieldValueError(key, 'unknown field');
      if (def.kind === 'computed') throw new FieldValueError(key, 'is computed and cannot be set');
      const v = normalizeValue(def, value, this.ids);
      if (v !== undefined) out[key] = v;
    }
    return out;
  }

  /** Rewrites this card's links and search index, then refreshes cards that hold copies of its values. */
  private async reindex(tx: SqlDriver, cardId: string): Promise<void> {
    await writeCardIndex(tx, this.types, cardId);
    await reindexReferrers(tx, this.types, cardId);
  }

  /** Creates a card; inside `tx` (another repo's transaction) it joins that transaction. */
  async create(input: { typeKey: string; name?: string; data?: CardData; isSample?: boolean }, tx?: SqlDriver): Promise<Card> {
    const db = tx ?? this.db;
    const type = await this.types.get(input.typeKey, db);
    const data = this.normalizeData(type, input.data ?? {});
    const name = input.name?.trim() || this.defaultName(type);
    const id = this.ids();
    const now = this.clock();
    await db.transaction(async (t) => {
      await t.execute(
        `INSERT INTO card (id, card_type_id, name, name_fold, data, is_sample, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, type.id, name, foldText(name), JSON.stringify(data), input.isSample ? 1 : 0, now, now],
      );
      await this.reindex(t, id);
    });
    if (tx) {
      const [row] = await tx.query<CardRow>(`${CARD_SELECT} WHERE c.id = ?`, [id]);
      return { ...toCard(row!), cover: null };
    }
    return (await this.get(id))!;
  }

  /**
   * Replaces every value of a card inside `tx`, validating each field like `setField`, then re-indexes.
   * A value the card already holds for a field its type no longer shows (a deleted field) is kept as it is.
   */
  async replaceData(id: string, data: CardData, tx: SqlDriver): Promise<void> {
    const [row] = await tx.query<{ type_key: string; data: string }>(
      'SELECT t.key AS type_key, c.data FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE c.id = ? AND c.deleted_at IS NULL', [id],
    );
    if (!row) throw new Error(`Card not found: ${id}`);
    const type = await this.types.get(row.type_key, tx);
    const stored = JSON.parse(row.data) as CardData;
    const kept: CardData = {};
    const known: CardData = {};
    for (const [key, value] of Object.entries(data)) {
      if (!findField(type, key) && key in stored) kept[key] = stored[key]!;
      else known[key] = value;
    }
    const normalized = { ...kept, ...this.normalizeData(type, known) };
    await tx.execute('UPDATE card SET data = ?, updated_at = ? WHERE id = ?', [JSON.stringify(normalized), this.clock(), id]);
    await this.reindex(tx, id);
  }

  async get(id: string, opts: { includeDeleted?: boolean } = {}): Promise<Card | null> {
    const [row] = await this.db.query<CardRow>(
      `${CARD_SELECT} WHERE c.id = ?${opts.includeDeleted ? '' : ' AND c.deleted_at IS NULL'}`, [id],
    );
    if (!row) return null;
    const card = toCard(row);
    card.cover = (await this.covers([id])).get(id) ?? null;
    return card;
  }

  private async requireLive(id: string): Promise<Card> {
    const card = await this.get(id);
    if (!card) throw new Error(`Card not found: ${id}`);
    return card;
  }

  async list(opts: ListCardsOptions = {}): Promise<CardSummary[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (!opts.includeDeleted) where.push('c.deleted_at IS NULL');
    if (opts.typeKeys?.length) {
      where.push(`t.key IN (${opts.typeKeys.map(() => '?').join(', ')})`);
      params.push(...opts.typeKeys);
    }
    if (opts.category) {
      where.push('t.category = ?');
      params.push(opts.category);
    }
    const q = opts.nameQuery ? foldText(opts.nameQuery) : '';
    if (q) {
      where.push("c.name_fold LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(q)}%`);
    }
    const sql = `SELECT c.id, t.key AS type_key, c.name, c.updated_at, c.deleted_at
                   FROM card c JOIN card_type t ON t.id = c.card_type_id
                  ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                  ORDER BY c.name_fold, c.id
                  ${opts.limit ? `LIMIT ${Math.max(1, Math.trunc(opts.limit))}` : ''}`;
    const rows = await this.db.query<{ id: string; type_key: string; name: string; updated_at: string; deleted_at: string | null }>(sql, params);
    return rows.map((r) => ({ id: r.id, typeKey: r.type_key, name: r.name, updatedAt: r.updated_at, deletedAt: r.deleted_at }));
  }

  async rename(id: string, name: string): Promise<Card> {
    const card = await this.requireLive(id);
    const type = await this.types.get(card.typeKey);
    const clean = name.trim() || this.defaultName(type);
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE card SET name = ?, name_fold = ?, updated_at = ? WHERE id = ?', [clean, foldText(clean), this.clock(), id]);
      await this.reindex(tx, id);
    });
    return (await this.get(id))!;
  }

  /**
   * Sets (or, with undefined, clears) one field. Validation happens before anything is written.
   * Citations already on the value (and on table cells, matched by row id) are kept unless `value`
   * carries its own `cites` (Phase 5 design §8).
   */
  async setField(id: string, fieldKey: string, value: FieldValue | undefined): Promise<Card> {
    const card = await this.requireLive(id);
    const type = await this.types.get(card.typeKey);
    const def = findField(type, fieldKey);
    if (!def) throw new FieldValueError(fieldKey, 'unknown field');
    if (def.kind === 'computed') throw new FieldValueError(fieldKey, 'is computed and cannot be set');
    if (value !== undefined) normalizeValue(def, value, this.ids); // shape errors before the transaction
    await this.db.transaction(async (tx) => {
      const [row] = await tx.query<{ data: string }>('SELECT data FROM card WHERE id = ?', [id]);
      const data = JSON.parse(row!.data) as CardData;
      const normalized = normalizeValue(def, mergeKeepingCites(data[fieldKey], value), this.ids);
      if (normalized === undefined) delete data[fieldKey];
      else data[fieldKey] = normalized;
      await tx.execute('UPDATE card SET data = ?, updated_at = ? WHERE id = ?', [JSON.stringify(data), this.clock(), id]);
      await this.reindex(tx, id);
    });
    return (await this.get(id))!;
  }

  /**
   * Replaces the citations on a field or a table cell; an empty list removes them. `cites` may be
   * built inside the transaction (from a source created in it), so a failed save leaves nothing.
   */
  async setCitations(cardId: string, at: CitePath, cites: Citation[] | ((tx: SqlDriver) => Promise<Citation[]>)): Promise<Card> {
    const card = await this.requireLive(cardId);
    const type = await this.types.get(card.typeKey);
    const def = findField(type, at.field);
    if (!def) throw new FieldValueError(at.field, 'unknown field');
    if (def.kind === 'computed') throw new FieldValueError(at.field, 'is computed and cannot be cited');
    const check = (list: Citation[]): Citation[] => list.map((c) => {
      if (!c || typeof c.sourceId !== 'string' || !c.sourceId) throw new FieldValueError(at.field, 'citation without a source');
      return c;
    });
    if (Array.isArray(cites)) check(cites);
    await this.db.transaction(async (tx) => {
      const clean = check(Array.isArray(cites) ? cites : await cites(tx));
      const [row] = await tx.query<{ data: string }>('SELECT data FROM card WHERE id = ?', [cardId]);
      const data = JSON.parse(row!.data) as CardData;
      const withCites = (fv: FieldValue | undefined): FieldValue | undefined => {
        const next: FieldValue = { ...(fv ?? { v: null }), cites: clean };
        if (!clean.length) delete next.cites;
        return next.v === null || next.v === undefined ? (clean.length ? next : undefined) : next;
      };
      if (!at.rowPath) {
        const next = withCites(data[at.field]);
        if (next === undefined) delete data[at.field];
        else data[at.field] = next;
      } else {
        const fail = (what: string): never => {
          throw new FieldValueError(at.field, what);
        };
        let cols = isRowsConfig(def.config) ? def.config.columns : fail('is not a table');
        let rows = data[at.field]?.v;
        let target: Row | undefined;
        at.rowPath.split('/').forEach((seg, i) => {
          let rowId = seg;
          if (i > 0) {
            const [colKey, rid] = seg.split(':');
            const col = target && cols.find((c) => c.key === colKey);
            if (!col || !isRowsConfig(col.config) || !rid) fail(`row not found: ${at.rowPath}`);
            cols = (col!.config as { columns: ColumnDef[] }).columns;
            rows = (target![colKey!] as FieldValue | undefined)?.v;
            rowId = rid!;
          }
          target = Array.isArray(rows) ? (rows as Row[]).find((r) => r._id === rowId) : undefined;
          if (!target) fail(`row not found: ${at.rowPath}`);
        });
        const col = cols.find((c) => c.key === at.column);
        if (!col) fail(`unknown column: ${at.column ?? ''}`);
        if (col!.kind === 'computed') fail(`${col!.key} is computed and cannot be cited`);
        const next = withCites(target![col!.key] as FieldValue | undefined);
        if (next === undefined) delete target![col!.key];
        else target![col!.key] = next;
        // A row left with no cells goes, as it would on any save.
        const field = normalizeValue(def, data[at.field], this.ids);
        if (field === undefined) delete data[at.field];
        else data[at.field] = field;
      }
      await tx.execute('UPDATE card SET data = ?, updated_at = ? WHERE id = ?', [JSON.stringify(data), this.clock(), cardId]);
      await this.reindex(tx, cardId);
    });
    return (await this.get(cardId))!;
  }

  async softDelete(id: string): Promise<void> {
    const now = this.clock();
    await this.db.execute('UPDATE card SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
  }

  /** Brings a card back and re-indexes it: linked cards may have changed while it was deleted. */
  async restore(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE card SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), id]);
      await writeCardIndex(tx, this.types, id);
    });
  }

  async outgoingRefs(id: string): Promise<RefLink[]> {
    const card = await this.get(id, { includeDeleted: true });
    if (!card) return [];
    const type = await this.types.get(card.typeKey);
    const rows = await this.db.query<{ field_path: string; target_id: string; target_name: string; target_type: string; target_deleted: string | null }>(
      `SELECT r.field_path, r.target_card_id AS target_id, t.name AS target_name, tt.key AS target_type, t.deleted_at AS target_deleted
         FROM card_ref r
         JOIN card t ON t.id = r.target_card_id
         JOIN card_type tt ON tt.id = t.card_type_id
        WHERE r.card_id = ?
        ORDER BY r.field_path, t.name_fold`,
      [id],
    );
    return rows.map((r) => ({
      cardId: card.id, cardName: card.name, cardTypeKey: card.typeKey, fieldPath: r.field_path,
      fieldLabel: fieldPathLabel(type, r.field_path), targetId: r.target_id, targetName: r.target_name,
      targetTypeKey: r.target_type, targetDeleted: r.target_deleted !== null,
    }));
  }

  async backlinks(id: string): Promise<RefLink[]> {
    const target = await this.get(id, { includeDeleted: true });
    if (!target) return [];
    const rows = await this.db.query<{ card_id: string; card_name: string; card_type: string; field_path: string }>(
      `SELECT r.card_id, c.name AS card_name, ct.key AS card_type, r.field_path
         FROM card_ref r
         JOIN card c ON c.id = r.card_id AND c.deleted_at IS NULL
         JOIN card_type ct ON ct.id = c.card_type_id
        WHERE r.target_card_id = ?
        ORDER BY ct.sort_order, c.name_fold, r.field_path`,
      [id],
    );
    const out: RefLink[] = [];
    for (const r of rows) {
      const type = await this.types.get(r.card_type);
      out.push({
        cardId: r.card_id, cardName: r.card_name, cardTypeKey: r.card_type, fieldPath: r.field_path,
        fieldLabel: fieldPathLabel(type, r.field_path), targetId: target.id, targetName: target.name,
        targetTypeKey: target.typeKey, targetDeleted: target.deletedAt !== null,
      });
    }
    return out;
  }
}
