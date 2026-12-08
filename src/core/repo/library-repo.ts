import type { SqlDriver, SqlValue } from '../db/driver';
import {
  isComputedConfig, isNumberConfig, isRowsConfig, type CardCover, type ChoiceConfig, type ColumnDef, type CoverLookup, type Quantity, type UnitSystem,
} from '../domain/types';
import { foldText } from '../text';
import { compileQuery, ftsMatchExpr } from '../search/compile';
import type { Condition, LibraryItem, LibraryQuery } from '../search/query-types';
import type { CardTypeRepo } from './card-type-repo';

export type IndexedPath = {
  path: string;
  label: string;
  kind: 'number' | 'choice' | 'ref' | 'date';
  unit?: Record<UnitSystem, string>;
  quantity?: Quantity;
  list?: string;
  targetTypes?: string[];
};

/** A quick-search hit: a card (`typeKey` = card type) or a source (`typeKey` = source kind). */
export type QuickResult = { kind: 'card' | 'source'; id: string; name: string; typeKey: string; snippet: string };

/** Sources shown after the cards in quick search. */
const QUICK_SOURCES = 3;

/**
 * Keeps only paths of live fields. A condition left with no live path matches nothing, so the
 * whole query does (null): a filter on a deleted field finds nothing until the field is restored.
 */
function liveConditions(conditions: Condition[], live: Set<string>, rows = ''): Condition[] | null {
  const out: Condition[] = [];
  for (const c of conditions) {
    if (c.kind === 'choice' || c.kind === 'ref' || c.kind === 'number' || c.kind === 'date') {
      // Row conditions name columns relative to their table.
      const paths = c.paths.filter((p) => live.has(rows ? `${rows}.${p}` : p));
      if (!paths.length) return null;
      out.push(paths.length === c.paths.length ? c : { ...c, paths });
    } else if (c.kind === 'row') {
      const where = liveConditions(c.where, live, rows ? `${rows}.${c.rows}` : c.rows);
      if (!where) return null;
      out.push({ ...c, where });
    } else {
      out.push(c);
    }
  }
  return out;
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export class LibraryRepo {
  constructor(
    private readonly db: SqlDriver,
    private readonly types: CardTypeRepo,
    private readonly covers: CoverLookup = () => Promise.resolve(new Map<string, CardCover>()),
  ) {}

  /** The given conflict ids plus every conflict that is "part of" them, at any depth. */
  async conflictDescendants(ids: string[]): Promise<string[]> {
    const all = new Set(ids);
    let frontier = [...ids];
    while (frontier.length) {
      const rows = await this.db.query<{ card_id: string }>(
        `SELECT ix.card_id FROM card_index ix JOIN card c ON c.id = ix.card_id AND c.deleted_at IS NULL
          WHERE ix.path = 'part_of' AND ix.key IN (${marks(frontier.length)})`,
        frontier,
      );
      frontier = rows.map((r) => r.card_id).filter((id) => !all.has(id));
      frontier.forEach((id) => all.add(id));
    }
    return [...all];
  }

  /** Reference conditions pointing at conflicts also match their sub-conflicts. */
  private async expandConflicts(conditions: Condition[]): Promise<Condition[]> {
    const out: Condition[] = [];
    for (const c of conditions) {
      if (c.kind === 'ref' && c.anyOf.length) {
        const conflicts = await this.db.query<{ id: string }>(
          `SELECT c.id FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE t.key = 'conflict' AND c.id IN (${marks(c.anyOf.length)})`,
          c.anyOf,
        );
        const extra = conflicts.length ? await this.conflictDescendants(conflicts.map((r) => r.id)) : [];
        out.push({ ...c, anyOf: [...new Set([...c.anyOf, ...extra])] });
      } else if (c.kind === 'row') {
        out.push({ ...c, where: await this.expandConflicts(c.where) });
      } else {
        out.push(c);
      }
    }
    return out;
  }

  async search(
    q: LibraryQuery,
    page: { limit: number; offset: number } = { limit: 200, offset: 0 },
    valuePaths: string[] = [],
  ): Promise<{ total: number; items: LibraryItem[] }> {
    const live = await this.livePaths();
    const conditions = liveConditions(q.conditions, live);
    if (!conditions) return { total: 0, items: [] };
    const sort = q.sort.path.startsWith('$') || live.has(q.sort.path) ? q.sort : { path: '$name', dir: 'asc' as const };
    const compiled = compileQuery({ ...q, sort, conditions: await this.expandConflicts(conditions) }, page);
    const rows = await this.db.query<{ id: string; type_key: string; name: string; is_sample: number; total: number }>(compiled.sql, compiled.params);
    // The page carries the total; only a page past the end needs a separate count.
    let total = rows[0]?.total ?? 0;
    if (!rows.length && page.offset > 0) {
      const [count] = await this.db.query<{ n: number }>(compiled.countSql, compiled.countParams);
      total = count?.n ?? 0;
    }
    const covers = rows.length ? await this.covers(rows.map((r) => r.id)) : new Map<string, CardCover>();
    const items: LibraryItem[] = rows.map((r) => ({
      id: r.id, typeKey: r.type_key, name: r.name, isSample: r.is_sample === 1, values: {}, cover: covers.get(r.id) ?? null,
    }));
    if (items.length) await this.fillValues(items, valuePaths);
    return { total, items };
  }

  private async fillValues(items: LibraryItem[], paths: string[]): Promise<void> {
    const byId = new Map(items.map((i) => [i.id, i]));
    const ids = [...byId.keys()];
    if (paths.length) {
      const rows = await this.db.query<{ card_id: string; path: string; num: number | null; d: number | null; de: number | null; key: string | null }>(
        `SELECT card_id, path, MAX(num) AS num, MIN(d_start) AS d, MAX(d_end) AS de, MIN(key) AS key FROM card_index
          WHERE card_id IN (${marks(ids.length)}) AND path IN (${marks(paths.length)}) GROUP BY card_id, path`,
        [...ids, ...paths],
      );
      for (const r of rows) {
        const item = byId.get(r.card_id);
        if (!item) continue;
        item.values[r.path] = r.num ?? r.d ?? r.key;
        if (r.d !== null) item.values[`${r.path}#end`] = r.de;
      }
    }
    const armor = await this.db.query<{ card_id: string; num: number }>(
      `SELECT z.card_id, MAX(e.num) AS num FROM card_index z
         JOIN card_index e ON e.card_id = z.card_id AND e.row_key = z.row_key AND e.path = 'armor.effective'
        WHERE z.path = 'armor.zone' AND z.key = 'hull_upper_front' AND z.card_id IN (${marks(ids.length)})
        GROUP BY z.card_id`,
      ids,
    );
    for (const r of armor) {
      const item = byId.get(r.card_id);
      if (item) item.values.$keyArmor = r.num;
    }
  }

  /** Best full-text matches with a highlighted snippet ([…] marks the match), then name matches. */
  async quickSearch(text: string, limit = 8): Promise<QuickResult[]> {
    const out: QuickResult[] = [];
    const expr = ftsMatchExpr(text);
    if (expr) {
      const rows = await this.db.query<{ id: string; name: string; type_key: string; snippet: string }>(
        `SELECT f.card_id AS id, c.name, t.key AS type_key, snippet(card_fts, -1, '[', ']', '…', 10) AS snippet
           FROM card_fts f
           JOIN card c ON c.id = f.card_id AND c.deleted_at IS NULL
           JOIN card_type t ON t.id = c.card_type_id
          WHERE card_fts MATCH ?
          ORDER BY bm25(card_fts, 0.0, 10.0, 5.0, 1.0)
          LIMIT ?`,
        [expr, limit],
      );
      out.push(...rows.map((r) => ({ kind: 'card' as const, id: r.id, name: r.name, typeKey: r.type_key, snippet: r.snippet })));
    }
    const fold = foldText(text);
    if (fold && out.length < limit) {
      const like = await this.db.query<{ id: string; name: string; type_key: string }>(
        `SELECT c.id, c.name, t.key AS type_key FROM card c JOIN card_type t ON t.id = c.card_type_id
          WHERE c.deleted_at IS NULL AND c.name_fold LIKE ? ESCAPE '\\' ORDER BY c.name_fold LIMIT ?`,
        [`%${fold.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`, limit] as SqlValue[],
      );
      for (const r of like) {
        if (out.length >= limit) break;
        if (!out.some((o) => o.id === r.id)) out.push({ kind: 'card', id: r.id, name: r.name, typeKey: r.type_key, snippet: r.name });
      }
    }
    if (fold) {
      const sources = await this.db.query<{ id: string; title: string; author: string | null; kind: string }>(
        `SELECT id, title, author, kind FROM source WHERE deleted_at IS NULL AND fold LIKE ? ESCAPE '\\' ORDER BY lower(title) LIMIT ?`,
        [`%${fold.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`, QUICK_SOURCES],
      );
      out.push(...sources.map((s) => ({ kind: 'source' as const, id: s.id, name: s.title, typeKey: s.kind, snippet: s.author ?? s.title })));
    }
    return out;
  }

  /** Filterable paths of every live field of every live type. */
  private async livePaths(): Promise<Set<string>> {
    const keys = (await this.types.list()).map((t) => t.key);
    return new Set((await this.indexedPaths(keys)).map((p) => p.path));
  }

  /** Every filterable/sortable path for the given card types, with labels like "Main guns › Gun › Caliber". */
  async indexedPaths(typeKeys: string[]): Promise<IndexedPath[]> {
    const out = new Map<string, IndexedPath>();
    const add = (p: IndexedPath) => {
      if (!out.has(p.path)) out.set(p.path, p);
    };
    const leaf = (col: ColumnDef, path: string, label: string, typeKey: string, allowRefs: boolean) => {
      if (col.kind === 'number' && isNumberConfig(col.config)) add({ path, label, kind: 'number', unit: col.config.unit, quantity: col.config.quantity });
      else if (col.kind === 'range' && isNumberConfig(col.config)) add({ path, label, kind: 'number', unit: col.config.unit, quantity: col.config.quantity });
      else if (col.kind === 'computed' && isComputedConfig(col.config)) add({ path, label, kind: 'number', unit: col.config.unit, quantity: col.config.quantity });
      else if (col.kind === 'date') add({ path, label, kind: 'date' });
      else if (col.kind === 'choice') {
        const cfg = col.config as ChoiceConfig;
        const list = cfg.listByType === 'roles' ? `roles_${typeKey}` : cfg.list;
        add({ path, label, kind: 'choice', ...(list ? { list } : {}) });
      } else if (col.kind === 'reference' && allowRefs) {
        const targets = (col.config as { targetTypes: string[] }).targetTypes;
        add({ path, label, kind: 'ref', targetTypes: targets });
        return targets;
      }
      return null;
    };
    const walk = async (cols: ColumnDef[], prefix: string, labelPrefix: string, typeKey: string) => {
      for (const col of cols) {
        const path = prefix ? `${prefix}.${col.key}` : col.key;
        const label = labelPrefix ? `${labelPrefix} › ${col.label}` : col.label;
        if (col.kind === 'rows' && isRowsConfig(col.config)) {
          await walk(col.config.columns, path, label, typeKey);
          continue;
        }
        const targets = leaf(col, path, label, typeKey, true);
        if (targets) {
          for (const tk of targets) {
            const tt = await this.types.get(tk);
            for (const tf of tt.groups.flatMap((g) => g.fields)) {
              if (tf.kind !== 'rows' && tf.kind !== 'reference') leaf(tf, `${path}>${tf.key}`, `${label} › ${tf.label}`, tk, false);
            }
          }
        }
      }
    };
    for (const typeKey of typeKeys) {
      const type = await this.types.get(typeKey);
      await walk(type.groups.flatMap((g) => g.fields), '', '', typeKey);
    }
    return [...out.values()];
  }
}
