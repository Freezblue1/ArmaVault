import type { SqlDriver, SqlValue } from '../db/driver';
import type { CardData, CardType, ChoiceConfig, ChoiceItem, ColumnDef, ReferenceConfig } from '../domain/types';
import { isRowsConfig, storedColumns } from '../domain/types';
import type { Clock, IdGen } from '../ids';
import type { LibraryQuery } from '../search/query-types';
import { reindexReferrers, writeCardIndex } from '../search/index-store';
import { foldText, slug } from '../text';
import type { CardTypeRepo } from './card-type-repo';
import { rewriteChoiceValues, rewriteQueryChoice } from './choice-rewrite';
import { uniqueKey } from './type-edit-repo';

type ItemRow = {
  id: string; list_key: string; key: string; label: string; sort_order: number; color: string | null; meta: string;
};

const parseMeta = (meta: string): { aliases?: string[] } & Record<string, unknown> => {
  try {
    const m = JSON.parse(meta) as unknown;
    return m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const aliasesOf = (meta: string): string[] => {
  const a = parseMeta(meta).aliases;
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
};

const toItem = (r: ItemRow): ChoiceItem => ({
  id: r.id, listKey: r.list_key, key: r.key, label: r.label, sortOrder: r.sort_order, color: r.color, aliases: aliasesOf(r.meta),
});
const cleanLabel = (s: string) => s.trim().replace(/\s+/g, ' ');

/** Choice lists a field (or a table's columns, at any depth) draws from. */
function listsIn(def: ColumnDef, typeKey: string): Set<string> {
  const out = new Set<string>();
  const visit = (c: ColumnDef) => {
    if (c.kind === 'choice') {
      const cfg = c.config as ChoiceConfig;
      const lk = cfg.listByType === 'roles' ? `roles_${typeKey}` : cfg.list;
      if (lk) out.add(lk);
    } else if (c.kind === 'rows' && isRowsConfig(c.config)) storedColumns(c.config).forEach(visit);
  };
  visit(def);
  return out;
}

/** Item keys of list `listKey` held under these fields (top level and table rows). */
function keysIn(defs: ColumnDef[], values: Record<string, unknown>, listKey: string, listOf: (d: ColumnDef) => string, out: Set<string> = new Set()): Set<string> {
  for (const d of defs) {
    const fv = values[d.key] as { v?: unknown } | undefined;
    if (!fv || typeof fv !== 'object') continue;
    if (d.kind === 'choice' && listOf(d) === listKey) {
      for (const k of Array.isArray(fv.v) ? fv.v : [fv.v]) if (typeof k === 'string') out.add(k);
    } else if (d.kind === 'rows' && isRowsConfig(d.config) && Array.isArray(fv.v)) {
      for (const row of fv.v as Record<string, unknown>[]) keysIn(storedColumns(d.config), row, listKey, listOf, out);
    }
  }
  return out;
}

export type ChoiceListSummary = {
  key: string; name: string; isBuiltin: boolean; itemCount: number; allowQuickAdd: boolean; usedBy: string[];
};

/**
 * Where one choice list is used: index paths per card type, linked (`ref>field`) paths, labels, and
 * the deleted (restorable) fields per type whose values the index leaves out but a merge must reach.
 */
type ListUse = { direct: Map<string, Set<string>>; linked: Set<string>; usedBy: string[]; dormant: Map<string, ColumnDef[]> };
type Impact = { cards: number; smartCollections: number };

export class ChoiceRepo {
  constructor(
    private readonly db: SqlDriver, private readonly ids: IdGen, private readonly clock: Clock,
    private readonly cardTypes: CardTypeRepo,
  ) {}

  async items(listKey: string, db: SqlDriver = this.db): Promise<ChoiceItem[]> {
    const rows = await db.query<ItemRow>(
      `SELECT i.id, l.key AS list_key, i.key, i.label, i.sort_order, i.color, i.meta
         FROM choice_item i JOIN choice_list l ON l.id = i.choice_list_id
        WHERE l.key = ? AND i.deleted_at IS NULL
        ORDER BY i.sort_order, i.label`,
      [listKey],
    );
    return rows.map(toItem);
  }

  /** The live item whose label or an alias matches, ignoring case and accents. */
  async find(listKey: string, label: string, db: SqlDriver = this.db): Promise<ChoiceItem | null> {
    const fold = foldText(label);
    const items = await this.items(listKey, db);
    return items.find((i) => foldText(i.label) === fold) ?? items.find((i) => i.aliases.some((a) => foldText(a) === fold)) ?? null;
  }

  async allowsQuickAdd(listKey: string, db: SqlDriver = this.db): Promise<boolean> {
    const [row] = await db.query<{ allow_quick_add: number }>(
      'SELECT allow_quick_add FROM choice_list WHERE key = ? AND deleted_at IS NULL', [listKey],
    );
    return row?.allow_quick_add === 1;
  }

  /** The choice list a field draws from; role fields use the card type's own list. */
  listKeyFor(def: ColumnDef, typeKey: string): string {
    const cfg = def.config as ChoiceConfig;
    if (cfg.listByType === 'roles') return `roles_${typeKey}`;
    if (!cfg.list) throw new Error(`Choice field ${def.key} has no list`);
    return cfg.list;
  }

  /** Adds an item by label, or returns the existing item whose label matches ignoring case/accents. */
  async quickAdd(listKey: string, label: string): Promise<ChoiceItem> {
    const clean = label.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A choice needs a label');
    return this.db.transaction(async (tx) => {
      const [list] = await tx.query<{ id: string; allow_quick_add: number }>(
        'SELECT id, allow_quick_add FROM choice_list WHERE key = ? AND deleted_at IS NULL', [listKey],
      );
      if (!list) throw new Error(`Unknown choice list: ${listKey}`);
      const fold = foldText(clean);
      const live = await tx.query<ItemRow & { label_fold: string }>(
        `SELECT id, ? AS list_key, key, label, label_fold, sort_order, color, meta FROM choice_item
          WHERE choice_list_id = ? AND deleted_at IS NULL ORDER BY sort_order`,
        [listKey, list.id],
      );
      const existing = live.find((i) => i.label_fold === fold) ?? live.find((i) => aliasesOf(i.meta).some((a) => foldText(a) === fold));
      if (existing) return toItem(existing);
      if (list.allow_quick_add !== 1) throw new Error(`The list "${listKey}" does not allow new choices`);

      const base = slug(clean) || 'item';
      const taken = new Set(
        (await tx.query<{ key: string }>('SELECT key FROM choice_item WHERE choice_list_id = ?', [list.id])).map((r) => r.key),
      );
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>(
        'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM choice_item WHERE choice_list_id = ?', [list.id],
      );
      const id = this.ids();
      const now = this.clock();
      await tx.execute(
        `INSERT INTO choice_item (id, choice_list_id, key, label, label_fold, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, list.id, key, clean, fold, next, now, now],
      );
      return { id, listKey, key, label: clean, sortOrder: next, color: null, aliases: [] };
    });
  }

  // ---------- editing (design §8) ----------

  private async listRow(key: string, db: SqlDriver = this.db): Promise<{ id: string; key: string; is_builtin: number }> {
    const [row] = await db.query<{ id: string; key: string; is_builtin: number }>(
      'SELECT id, key, is_builtin FROM choice_list WHERE key = ? AND deleted_at IS NULL', [key],
    );
    if (!row) throw new Error(`Unknown choice list: ${key}`);
    return row;
  }

  private async itemRow(id: string, db: SqlDriver = this.db): Promise<ItemRow & { choice_list_id: string }> {
    const [row] = await db.query<ItemRow & { choice_list_id: string }>(
      `SELECT i.id, i.choice_list_id, l.key AS list_key, i.key, i.label, i.sort_order, i.color, i.meta
         FROM choice_item i JOIN choice_list l ON l.id = i.choice_list_id WHERE i.id = ? AND i.deleted_at IS NULL`,
      [id],
    );
    if (!row) throw new Error('Unknown choice');
    return row;
  }

  /** Every live type's choice fields and columns, grouped by the list they draw from. */
  private async listUses(): Promise<Map<string, ListUse>> {
    const uses = new Map<string, ListUse>();
    const use = (lk: string) => {
      let u = uses.get(lk);
      if (!u) uses.set(lk, (u = { direct: new Map(), linked: new Set(), usedBy: [], dormant: new Map() }));
      return u;
    };
    const listOf = (def: ColumnDef, typeKey: string): string | null => {
      const cfg = def.config as ChoiceConfig;
      return cfg.listByType === 'roles' ? `roles_${typeKey}` : (cfg.list ?? null);
    };
    const loaded = new Map<string, CardType>();
    for (const t of await this.cardTypes.list()) loaded.set(t.key, await this.cardTypes.get(t.key));
    for (const type of loaded.values()) {
      const walk = (cols: ColumnDef[], prefix: string, labels: string[]) => {
        for (const col of cols) {
          const path = prefix ? `${prefix}.${col.key}` : col.key;
          if (col.kind === 'choice') {
            const lk = listOf(col, type.key);
            if (!lk) continue;
            const u = use(lk);
            if (!u.direct.has(type.key)) u.direct.set(type.key, new Set());
            u.direct.get(type.key)!.add(path);
            u.usedBy.push([type.name, ...labels, col.label].join(' › '));
          } else if (col.kind === 'rows' && isRowsConfig(col.config)) {
            walk(col.config.columns, path, [...labels, col.label]);
            // Removed columns are out of the index but their values stay in the rows.
            const removed = col.config.deletedColumns ?? [];
            for (const lk of removed.length ? listsIn({ ...col, config: { columns: removed } }, type.key) : []) {
              const u = use(lk);
              if (!u.dormant.has(type.key)) u.dormant.set(type.key, []);
              u.dormant.get(type.key)!.push(col);
            }
          } else if (col.kind === 'reference') {
            for (const tk of (col.config as ReferenceConfig).targetTypes ?? []) {
              for (const f of loaded.get(tk)?.groups.flatMap((g) => g.fields) ?? []) {
                const lk = f.kind === 'choice' ? listOf(f, tk) : null;
                if (lk) use(lk).linked.add(`${path}>${f.key}`);
              }
            }
          }
        }
      };
      walk(type.groups.flatMap((g) => g.fields), '', []);
    }
    // Deleted fields, and fields of deleted or removed sections, of live types: their values stay on cards.
    const dormant = await this.db.query<{ type_key: string; key: string; label: string; kind: string; config: string }>(
      `SELECT DISTINCT t.key AS type_key, f.key, f.label, f.kind, f.config
         FROM card_type t JOIN card_type_group ctg ON ctg.card_type_id = t.id
         JOIN field_group g ON g.id = ctg.field_group_id JOIN field_def f ON f.field_group_id = g.id
        WHERE t.deleted_at IS NULL AND (f.deleted_at IS NOT NULL OR g.deleted_at IS NOT NULL OR ctg.deleted_at IS NOT NULL)`,
    );
    for (const d of dormant) {
      const type = loaded.get(d.type_key);
      if (!type || type.groups.some((g) => g.fields.some((f) => f.key === d.key))) continue;
      const def: ColumnDef = { key: d.key, label: d.label, kind: d.kind as ColumnDef['kind'], config: JSON.parse(d.config) as ColumnDef['config'] };
      for (const lk of listsIn(def, d.type_key)) {
        const u = use(lk);
        if (!u.dormant.has(d.type_key)) u.dormant.set(d.type_key, []);
        u.dormant.get(d.type_key)!.push(def);
      }
    }
    return uses;
  }

  async lists(): Promise<ChoiceListSummary[]> {
    const rows = await this.db.query<{ key: string; name: string; is_builtin: number; allow_quick_add: number; n: number }>(
      `SELECT l.key, l.name, l.is_builtin, l.allow_quick_add,
              (SELECT COUNT(*) FROM choice_item i WHERE i.choice_list_id = l.id AND i.deleted_at IS NULL) AS n
         FROM choice_list l WHERE l.deleted_at IS NULL ORDER BY l.name`,
    );
    const uses = await this.listUses();
    const typeNames = new Map((await this.cardTypes.list()).map((t) => [`roles_${t.key}`, t.name]));
    return rows
      .map((r) => ({
        key: r.key,
        name: typeNames.has(r.key) ? `Roles — ${typeNames.get(r.key)!}` : r.name,
        isBuiltin: r.is_builtin === 1,
        itemCount: r.n,
        allowQuickAdd: r.allow_quick_add === 1,
        usedBy: uses.get(r.key)?.usedBy ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async createList(name: string): Promise<string> {
    const clean = cleanLabel(name);
    if (!clean) throw new Error('A list needs a name');
    const all = await this.db.query<{ key: string; name: string; deleted_at: string | null }>('SELECT key, name, deleted_at FROM choice_list');
    if (all.some((l) => !l.deleted_at && foldText(l.name) === foldText(clean))) throw new Error(`A list called "${clean}" already exists`);
    const key = uniqueKey(slug(clean) || 'list', new Set(all.map((l) => l.key)));
    const now = this.clock();
    await this.db.execute(
      `INSERT INTO choice_list (id, key, name, allow_quick_add, is_builtin, created_at, updated_at) VALUES (?, ?, ?, 1, 0, ?, ?)`,
      [this.ids(), key, clean, now, now],
    );
    return key;
  }

  async deleteList(key: string): Promise<void> {
    const list = await this.listRow(key);
    if (list.is_builtin === 1) throw new Error('Built-in lists can’t be deleted');
    const usedBy = (await this.listUses()).get(key)?.usedBy ?? [];
    if (usedBy.length) throw new Error(`This list is used by ${usedBy.join(', ')}`);
    const now = this.clock();
    await this.db.execute('UPDATE choice_list SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, list.id]);
  }

  async setQuickAdd(key: string, on: boolean): Promise<void> {
    const list = await this.listRow(key);
    await this.db.execute('UPDATE choice_list SET allow_quick_add = ?, updated_at = ? WHERE id = ?', [on ? 1 : 0, this.clock(), list.id]);
  }

  /** Adds an item from the list editor (allowed even when quick-add is off). */
  async addItem(listKey: string, label: string, db: SqlDriver = this.db): Promise<ChoiceItem> {
    const clean = cleanLabel(label);
    if (!clean) throw new Error('A choice needs a label');
    return db.transaction(async (tx) => {
      const list = await this.listRow(listKey, tx);
      const rows = await tx.query<{ key: string; label: string; label_fold: string; deleted_at: string | null }>(
        'SELECT key, label, label_fold, deleted_at FROM choice_item WHERE choice_list_id = ?', [list.id],
      );
      const clash = rows.find((r) => !r.deleted_at && r.label_fold === foldText(clean));
      if (clash) throw new Error(`"${clash.label}" is already in this list`);
      const key = uniqueKey(slug(clean) || 'item', new Set(rows.map((r) => r.key)));
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>(
        'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM choice_item WHERE choice_list_id = ?', [list.id],
      );
      const id = this.ids();
      const now = this.clock();
      await tx.execute(
        `INSERT INTO choice_item (id, choice_list_id, key, label, label_fold, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, list.id, key, clean, foldText(clean), next, now, now],
      );
      return { id, listKey, key, label: clean, sortOrder: next, color: null, aliases: [] };
    });
  }

  async renameItem(itemId: string, label: string): Promise<void> {
    const item = await this.itemRow(itemId);
    const clean = cleanLabel(label);
    if (!clean) throw new Error('A choice needs a label');
    const [clash] = await this.db.query<{ label: string }>(
      'SELECT label FROM choice_item WHERE choice_list_id = ? AND label_fold = ? AND id <> ? AND deleted_at IS NULL',
      [item.choice_list_id, foldText(clean), item.id],
    );
    if (clash) throw new Error(`"${clash.label}" is already in this list`);
    await this.db.execute('UPDATE choice_item SET label = ?, label_fold = ?, updated_at = ? WHERE id = ?',
      [clean, foldText(clean), this.clock(), item.id]);
  }

  async moveItem(itemId: string, toIndex: number): Promise<void> {
    const item = await this.itemRow(itemId);
    await this.db.transaction(async (tx) => {
      const rows = await tx.query<{ id: string }>(
        'SELECT id FROM choice_item WHERE choice_list_id = ? AND deleted_at IS NULL ORDER BY sort_order, label', [item.choice_list_id],
      );
      const from = rows.findIndex((r) => r.id === item.id);
      const [moved] = rows.splice(from, 1);
      rows.splice(Math.max(0, Math.min(toIndex, rows.length)), 0, moved!);
      const now = this.clock();
      for (const [i, r] of rows.entries()) await tx.execute('UPDATE choice_item SET sort_order = ?, updated_at = ? WHERE id = ?', [i, now, r.id]);
    });
  }

  async setColor(itemId: string, color: string | null): Promise<void> {
    const item = await this.itemRow(itemId);
    await this.db.execute('UPDATE choice_item SET color = ?, updated_at = ? WHERE id = ?', [color, this.clock(), item.id]);
  }

  /** SQL matching card_index rows on the list's paths, each path limited to the types that use this list there. */
  private pathFilter(u: ListUse | undefined): { sql: string; args: SqlValue[] } | null {
    if (!u?.direct.size) return null;
    const parts: string[] = [];
    const args: SqlValue[] = [];
    for (const [typeKey, paths] of u.direct) {
      parts.push(`(t.key = ? AND ci.path IN (${[...paths].map(() => '?').join(', ')}))`);
      args.push(typeKey, ...paths);
    }
    return { sql: `(${parts.join(' OR ')})`, args };
  }

  /** Top-level field paths that use this list (library filters can only target these). */
  async filterPaths(listKey: string): Promise<string[]> {
    const u = (await this.listUses()).get(listKey);
    return [...new Set([...(u?.direct.values() ?? [])].flatMap((s) => [...s]).filter((p) => !p.includes('.')))];
  }

  /** Live cards per item key of this list, table rows included. */
  async usage(listKey: string): Promise<Record<string, number>> {
    const u = (await this.listUses()).get(listKey);
    const holders = new Map<string, Set<string>>();
    const add = (key: string, cardId: string) => {
      if (!holders.has(key)) holders.set(key, new Set());
      holders.get(key)!.add(cardId);
    };
    const f = this.pathFilter(u);
    if (f) {
      const rows = await this.db.query<{ key: string; card_id: string }>(
        `SELECT DISTINCT ci.key, ci.card_id FROM card_index ci
           JOIN card c ON c.id = ci.card_id AND c.deleted_at IS NULL JOIN card_type t ON t.id = c.card_type_id
          WHERE ci.key IS NOT NULL AND ${f.sql}`,
        f.args,
      );
      for (const r of rows) add(r.key, r.card_id);
    }
    for (const c of await this.dormantCards(this.db, u)) {
      if (c.live !== 1) continue;
      const defs = u!.dormant.get(c.type_key)!;
      for (const k of keysIn(defs, JSON.parse(c.data) as Record<string, unknown>, listKey, (d) => this.listKeyFor(d, c.type_key))) add(k, c.id);
    }
    return Object.fromEntries([...holders].map(([k, ids]) => [k, ids.size]));
  }

  /** Every card (trashed too) of a type that has a deleted field using the list. */
  private async dormantCards(tx: SqlDriver, u: ListUse | undefined): Promise<{ id: string; type_key: string; data: string; live: number }[]> {
    const typeKeys = [...(u?.dormant.keys() ?? [])];
    if (!typeKeys.length) return [];
    return tx.query(
      `SELECT c.id, t.key AS type_key, c.data, c.deleted_at IS NULL AS live FROM card c JOIN card_type t ON t.id = c.card_type_id
        WHERE t.key IN (${typeKeys.map(() => '?').join(', ')})`,
      typeKeys,
    );
  }

  /** Cards that may hold the item: through the index, plus every card of a type with a deleted field using the list. */
  private async allCandidates(tx: SqlDriver, u: ListUse | undefined, itemKey: string) {
    const out = new Map((await this.candidates(tx, u, itemKey)).map((c) => [c.id, c]));
    for (const c of await this.dormantCards(tx, u)) if (!out.has(c.id)) out.set(c.id, c);
    return [...out.values()];
  }

  /** A card's type with its deleted fields that use the list added back, so a rewrite reaches them. */
  private async rewriteType(tx: SqlDriver, u: ListUse | undefined, typeKey: string): Promise<CardType> {
    const type = await this.cardTypes.get(typeKey, tx);
    // Live fields (tables with removed columns) are already rewritten through their stored columns.
    const live = new Set(type.groups.flatMap((g) => g.fields.map((f) => f.key)));
    const extra = u?.dormant.get(typeKey)?.filter((d) => !live.has(d.key));
    if (!extra?.length) return type;
    return { ...type, groups: [...type.groups, { id: '', key: '', label: '', sortOrder: type.groups.length, copiedFrom: null, isBuiltin: false, fields: extra.map((d, i) => ({ ...d, id: '', sortOrder: i, isBuiltin: false, hidden: false })) }] };
  }

  private async candidates(tx: SqlDriver, u: ListUse | undefined, itemKey: string): Promise<{ id: string; type_key: string; data: string; live: number }[]> {
    const f = this.pathFilter(u);
    if (!f) return [];
    return tx.query(
      `SELECT c.id, t.key AS type_key, c.data, c.deleted_at IS NULL AS live FROM card c JOIN card_type t ON t.id = c.card_type_id
        WHERE c.id IN (SELECT ci.card_id FROM card_index ci JOIN card c2 ON c2.id = ci.card_id JOIN card_type t ON t.id = c2.card_type_id
                        WHERE ci.key = ? AND ${f.sql})`,
      [itemKey, ...f.args],
    );
  }

  private allPaths(u: ListUse | undefined): Set<string> {
    return new Set([...(u?.direct.values() ?? [])].flatMap((s) => [...s]).concat([...(u?.linked ?? [])]));
  }

  private async smartRows(tx: SqlDriver): Promise<{ id: string; query: string }[]> {
    return tx.query('SELECT id, query FROM smart_collection WHERE deleted_at IS NULL');
  }

  /** How many live cards and smart collections hold this item. */
  async removalImpact(itemId: string): Promise<Impact> {
    const item = await this.itemRow(itemId);
    const u = (await this.listUses()).get(item.list_key);
    let cards = 0;
    for (const c of await this.allCandidates(this.db, u, item.key)) {
      if (c.live !== 1) continue;
      const type = await this.rewriteType(this.db, u, c.type_key);
      if (rewriteChoiceValues(type, JSON.parse(c.data) as CardData, item.list_key, item.key, null, (def) => this.listKeyFor(def, c.type_key)).changed) cards++;
    }
    const paths = this.allPaths(u);
    const smartCollections = (await this.smartRows(this.db))
      .filter((s) => rewriteQueryChoice(JSON.parse(s.query) as LibraryQuery, paths, item.key, null).changed).length;
    return { cards, smartCollections };
  }

  /** Rewrites cards and saved filters from `item` to `to` (null clears), then retires the item. */
  private async replace(item: ItemRow, to: string | null, u: ListUse | undefined, tx: SqlDriver): Promise<Impact> {
    const now = this.clock();
    let cards = 0;
    for (const c of await this.allCandidates(tx, u, item.key)) {
      const type = await this.rewriteType(tx, u, c.type_key);
      const r = rewriteChoiceValues(type, JSON.parse(c.data) as CardData, item.list_key, item.key, to, (def) => this.listKeyFor(def, c.type_key));
      if (!r.changed) continue;
      await tx.execute('UPDATE card SET data = ?, updated_at = ? WHERE id = ?', [JSON.stringify(r.data), now, c.id]);
      await writeCardIndex(tx, this.cardTypes, c.id);
      await reindexReferrers(tx, this.cardTypes, c.id);
      if (c.live === 1) cards++;
    }
    const paths = this.allPaths(u);
    let smartCollections = 0;
    for (const s of await this.smartRows(tx)) {
      const r = rewriteQueryChoice(JSON.parse(s.query) as LibraryQuery, paths, item.key, to);
      if (!r.changed) continue;
      await tx.execute('UPDATE smart_collection SET query = ?, updated_at = ? WHERE id = ?', [JSON.stringify(r.query), now, s.id]);
      smartCollections++;
    }
    await tx.execute('UPDATE choice_item SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, item.id]);
    return { cards, smartCollections };
  }

  /** Merges one item into another: cards and saved filters move over, the old label becomes an alias. */
  async merge(fromItemId: string, intoItemId: string): Promise<Impact> {
    if (fromItemId === intoItemId) throw new Error('Pick a different choice to merge into');
    const uses = await this.listUses();
    return this.db.transaction(async (tx) => {
      const from = await this.itemRow(fromItemId, tx);
      const into = await this.itemRow(intoItemId, tx);
      if (from.choice_list_id !== into.choice_list_id) throw new Error('Choices can only merge within one list');
      const impact = await this.replace(from, into.key, uses.get(from.list_key), tx);
      const meta = parseMeta(into.meta);
      const aliases: string[] = [];
      for (const a of [...aliasesOf(into.meta), from.label, ...aliasesOf(from.meta)]) {
        if (foldText(a) !== foldText(into.label) && !aliases.some((x) => foldText(x) === foldText(a))) aliases.push(a);
      }
      await tx.execute('UPDATE choice_item SET meta = ?, updated_at = ? WHERE id = ?',
        [JSON.stringify({ ...meta, aliases }), this.clock(), into.id]);
      return impact;
    });
  }

  /** Removes an item, clearing it from every card and saved filter. */
  async removeItem(itemId: string): Promise<Impact> {
    const uses = await this.listUses();
    return this.db.transaction(async (tx) => {
      const item = await this.itemRow(itemId, tx);
      return this.replace(item, null, uses.get(item.list_key), tx);
    });
  }

  async aliases(itemId: string): Promise<string[]> {
    return aliasesOf((await this.itemRow(itemId)).meta);
  }

  async removeAlias(itemId: string, alias: string): Promise<void> {
    const item = await this.itemRow(itemId);
    const meta = parseMeta(item.meta);
    const aliases = aliasesOf(item.meta).filter((a) => foldText(a) !== foldText(alias));
    await this.db.execute('UPDATE choice_item SET meta = ?, updated_at = ? WHERE id = ?',
      [JSON.stringify({ ...meta, aliases }), this.clock(), item.id]);
  }
}
