import type { SqlValue } from '../db/driver';
import type { Condition, LibraryQuery, SortSpec } from './query-types';

/**
 * Turns free text into a safe FTS5 expression: every run of letters/digits becomes a quoted
 * prefix term, all of which must match. Returns null when nothing searchable is left.
 */
export function ftsMatchExpr(text: string): string | null {
  const terms = text.match(/[\p{L}\p{N}]+/gu);
  if (!terms?.length) return null;
  return terms.map((t) => `"${t}"*`).join(' ');
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

type Sql = { sql: string; params: SqlValue[] };

/** Predicate on one card_index alias for a value condition (choice, ref, number, date). */
function valuePredicate(alias: string, c: Condition, prefix: string): Sql | null {
  const paths = 'paths' in c ? c.paths.map((p) => (prefix ? `${prefix}.${p}` : p)) : [];
  const pathSql = `${alias}.path IN (${marks(paths.length)})`;
  switch (c.kind) {
    case 'choice':
    case 'ref':
      if (!c.anyOf.length || !paths.length) return null;
      return { sql: `${pathSql} AND ${alias}.key IN (${marks(c.anyOf.length)})`, params: [...paths, ...c.anyOf] };
    case 'number': {
      if (!paths.length) return null;
      const parts = [pathSql, `${alias}.num IS NOT NULL`];
      const params: SqlValue[] = [...paths];
      if (c.min !== undefined) {
        parts.push(`${alias}.num >= ?`);
        params.push(c.min);
      }
      if (c.max !== undefined) {
        parts.push(`${alias}.num <= ?`);
        params.push(c.max);
      }
      return { sql: parts.join(' AND '), params };
    }
    case 'date': {
      if (!paths.length) return null;
      const parts = [pathSql, `${alias}.d_start IS NOT NULL`];
      const params: SqlValue[] = [...paths];
      if (c.from !== undefined) {
        parts.push(`${alias}.d_end >= ?`);
        params.push(c.from);
      }
      if (c.to !== undefined) {
        parts.push(`${alias}.d_start <= ?`);
        params.push(c.to);
      }
      return { sql: parts.join(' AND '), params };
    }
    default:
      return null;
  }
}

const has = (path: string, extra = '') => `c.id IN (SELECT card_id FROM card_index WHERE path = '${path}'${extra})`;

function conditionSql(c: Condition): Sql | null {
  switch (c.kind) {
    case 'category':
      return c.anyOf.length ? { sql: `t.category IN (${marks(c.anyOf.length)})`, params: [...c.anyOf] } : null;
    case 'type':
      return c.anyOf.length ? { sql: `t.key IN (${marks(c.anyOf.length)})`, params: [...c.anyOf] } : null;
    case 'choice':
    case 'ref':
    case 'number':
    case 'date': {
      const p = valuePredicate('ix', c, '');
      return p && { sql: `c.id IN (SELECT ix.card_id FROM card_index ix WHERE ${p.sql})`, params: p.params };
    }
    case 'inService': {
      const to = Math.trunc(c.to) * 10000 + 1231;
      const from = Math.trunc(c.from) * 10000 + 101;
      const parts = [
        has('service_entry', ' AND d_start <= ?'),
        `(${has('retirement', ' AND d_end >= ?')} OR ${has('service_status', " AND key = 'in_service'")} OR c.id NOT IN (SELECT card_id FROM card_index WHERE path = 'retirement'))`,
      ];
      if (!c.includePrototypes) parts.push(`c.id NOT IN (SELECT card_id FROM card_index WHERE path = 'service_status' AND key = 'prototype_only')`);
      return { sql: parts.join(' AND '), params: [to, from] };
    }
    case 'row': {
      const preds = c.where.map((w, i) => valuePredicate(`r${i}`, w, c.rows)).filter((p): p is Sql => p !== null);
      if (!preds.length) return null;
      const joins = preds
        .slice(1)
        .map((_, i) => `JOIN card_index r${i + 1} ON r${i + 1}.card_id = r0.card_id AND r${i + 1}.row_key = r0.row_key`)
        .join(' ');
      return {
        sql: `c.id IN (SELECT r0.card_id FROM card_index r0 ${joins} WHERE r0.row_key IS NOT NULL AND ${preds.map((p) => `(${p.sql})`).join(' AND ')})`,
        params: preds.flatMap((p) => p.params),
      };
    }
    case 'tag':
      return c.anyOf.length
        ? {
            sql: `c.id IN (SELECT ct.card_id FROM card_tag ct JOIN tag g ON g.id = ct.tag_id AND g.deleted_at IS NULL
                   WHERE ct.deleted_at IS NULL AND ct.tag_id IN (${marks(c.anyOf.length)}))`,
            params: [...c.anyOf],
          }
        : null;
    case 'collection':
      return c.anyOf.length
        ? {
            sql: `c.id IN (SELECT cc.card_id FROM collection_card cc JOIN collection k ON k.id = cc.collection_id AND k.deleted_at IS NULL
                   WHERE cc.deleted_at IS NULL AND cc.collection_id IN (${marks(c.anyOf.length)}))`,
            params: [...c.anyOf],
          }
        : null;
    case 'text': {
      const expr = ftsMatchExpr(c.query);
      return expr ? { sql: 'c.id IN (SELECT card_id FROM card_fts WHERE card_fts MATCH ?)', params: [expr] } : null;
    }
  }
}

function sortSql(sort: SortSpec): Sql & { value?: string } {
  const dir = sort.dir === 'desc' ? 'DESC' : 'ASC';
  switch (sort.path) {
    case '$name':
      return { sql: `c.name_fold ${dir}, c.id`, params: [] };
    case '$type':
      return { sql: `t.sort_order ${dir}, c.name_fold, c.id`, params: [] };
    case '$created':
      return { sql: `c.created_at ${dir}, c.name_fold, c.id`, params: [] };
    case '$updated':
      return { sql: `c.updated_at ${dir}, c.name_fold, c.id`, params: [] };
  }
  const numAgg = sort.agg === 'min' ? 'MIN' : 'MAX';
  const dateAgg = sort.agg === 'max' ? 'MAX' : 'MIN';
  const value = `(SELECT CASE WHEN ${numAgg}(num) IS NOT NULL THEN ${numAgg}(num) WHEN ${dateAgg}(d_start) IS NOT NULL THEN ${dateAgg}(d_start) ELSE MIN(key) END
                  FROM card_index WHERE card_id = c.id AND path = ?)`;
  // The value is computed once per card as column "sv"; empty values last in both directions, then by name.
  return { sql: `sv IS NULL, sv ${dir}, name_fold, id`, params: [sort.path], value };
}

/**
 * Compiles a library query into parameterized SQL (Phase 2 design §6). Conflict expansion to
 * sub-conflicts happens before this, in LibraryRepo. With no type, category, tag or collection
 * condition, only vehicles are shown.
 */
export function compileQuery(q: LibraryQuery, page: { limit: number; offset: number }): {
  sql: string; params: SqlValue[]; countSql: string; countParams: SqlValue[];
} {
  const where: string[] = ['c.deleted_at IS NULL'];
  const params: SqlValue[] = [];
  const scoped = q.conditions.some((c) => ['category', 'type', 'tag', 'collection'].includes(c.kind));
  if (!scoped) where.push("t.category = 'vehicle'");
  for (const c of q.conditions) {
    const s = conditionSql(c);
    if (s) {
      where.push(`(${s.sql})`);
      params.push(...s.params);
    }
  }
  const from = `FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE ${where.join(' AND ')}`;
  const order = sortSql(q.sort);
  const pageParams = [Math.max(1, Math.trunc(page.limit)), Math.max(0, Math.trunc(page.offset))];
  const sql = order.value
    ? `SELECT id, type_key, name, is_sample, COUNT(*) OVER () AS total FROM (
         SELECT c.id, t.key AS type_key, c.name, c.is_sample, c.name_fold, ${order.value} AS sv ${from}
       ) ORDER BY ${order.sql} LIMIT ? OFFSET ?`
    : `SELECT c.id, t.key AS type_key, c.name, c.is_sample, COUNT(*) OVER () AS total ${from} ORDER BY ${order.sql} LIMIT ? OFFSET ?`;
  return {
    sql,
    params: order.value ? [...order.params, ...params, ...pageParams] : [...params, ...order.params, ...pageParams],
    countSql: `SELECT COUNT(*) AS n ${from}`,
    countParams: params,
  };
}
