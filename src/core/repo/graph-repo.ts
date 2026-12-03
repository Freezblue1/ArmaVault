import type { RelationCategory } from '../builtin/relation-types';
import type { SqlDriver, SqlValue } from '../db/driver';
import type { CardCover, CoverLookup } from '../domain/types';
import type { Clock, IdGen } from '../ids';
import { PART_PATHS, serviceYears } from './relation-repo';

/** Which kinds of line a graph shows (Phase 4 design §5). */
export type GraphShow = { categories: RelationCategory[]; sharedParts: boolean; links: boolean };
export type GraphNode = {
  cardId: string; name: string; typeKey: string; years: string; x: number; y: number; pinned: boolean; cover: CardCover | null;
};
export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  kind: 'relation' | 'shared' | 'link';
  category?: RelationCategory;
  typeKey?: string;
  label: string;
};
export type CardBrief = Omit<GraphNode, 'x' | 'y' | 'pinned'>;
export type NodePlacement = { cardId: string; x: number; y: number; pinned: boolean };
export type GraphLayout = { id: string; name: string; show: GraphShow; nodes: GraphNode[] };

export const DEFAULT_GRAPH_SHOW: GraphShow = {
  categories: ['lineage', 'rival', 'shared', 'together', 'custom'],
  sharedParts: false,
  links: false,
};
/** Most cards one drop, focus or expand adds to a canvas. */
export const GRAPH_DROP_LIMIT = 300;

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');
const CHUNK = 100;

function parseShow(json: string): GraphShow {
  try {
    const v = JSON.parse(json) as Partial<GraphShow>;
    return {
      categories: Array.isArray(v.categories) ? v.categories : DEFAULT_GRAPH_SHOW.categories,
      sharedParts: v.sharedParts === true,
      links: v.links === true,
    };
  } catch {
    return DEFAULT_GRAPH_SHOW;
  }
}

function cleanName(name: string): string {
  const n = name.trim();
  if (!n) throw new Error('A layout needs a name');
  return n;
}

export class GraphRepo {
  constructor(
    protected readonly db: SqlDriver,
    protected readonly ids: IdGen,
    protected readonly clock: Clock,
    protected readonly covers: CoverLookup = () => Promise.resolve(new Map<string, CardCover>()),
  ) {}

  async list(): Promise<{ id: string; name: string; nodeCount: number }[]> {
    const rows = await this.db.query<{ id: string; name: string; n: number }>(
      `SELECT l.id, l.name,
              (SELECT COUNT(*) FROM graph_layout_node n JOIN card c ON c.id = n.card_id AND c.deleted_at IS NULL
                WHERE n.layout_id = l.id AND n.deleted_at IS NULL) AS n
         FROM graph_layout l WHERE l.deleted_at IS NULL ORDER BY l.name COLLATE NOCASE, l.created_at`,
    );
    return rows.map((r) => ({ id: r.id, name: r.name, nodeCount: r.n }));
  }

  async get(id: string): Promise<GraphLayout | null> {
    const [l] = await this.db.query<{ id: string; name: string; show: string }>(
      'SELECT id, name, show FROM graph_layout WHERE id = ? AND deleted_at IS NULL', [id],
    );
    if (!l) return null;
    const rows = await this.db.query<{
      card_id: string; name: string; type_key: string; x: number; y: number; pinned: number; entry: number | null; retired: number | null;
    }>(
      `SELECT n.card_id, c.name, t.key AS type_key, n.x, n.y, n.pinned,
              (SELECT MIN(d_start) FROM card_index WHERE card_id = c.id AND path = 'service_entry') AS entry,
              (SELECT MAX(d_end) FROM card_index WHERE card_id = c.id AND path = 'retirement') AS retired
         FROM graph_layout_node n
         JOIN card c ON c.id = n.card_id AND c.deleted_at IS NULL
         JOIN card_type t ON t.id = c.card_type_id
        WHERE n.layout_id = ? AND n.deleted_at IS NULL
        ORDER BY c.name_fold`,
      [id],
    );
    const covers = await this.covers(rows.map((r) => r.card_id));
    return {
      id: l.id, name: l.name, show: parseShow(l.show),
      nodes: rows.map((r) => ({
        cardId: r.card_id, name: r.name, typeKey: r.type_key, years: serviceYears(r.entry, r.retired),
        x: r.x, y: r.y, pinned: r.pinned === 1, cover: covers.get(r.card_id) ?? null,
      })),
    };
  }

  /** Name, type and service years of the live cards among `cardIds`, ordered by name. */
  async describe(cardIds: string[]): Promise<CardBrief[]> {
    const rows: { id: string; name: string; type_key: string; fold: string; entry: number | null; retired: number | null }[] = [];
    for (let i = 0; i < cardIds.length; i += CHUNK) {
      const part = cardIds.slice(i, i + CHUNK);
      rows.push(...(await this.db.query<(typeof rows)[number]>(
        `SELECT c.id, c.name, c.name_fold AS fold, t.key AS type_key,
                (SELECT MIN(d_start) FROM card_index WHERE card_id = c.id AND path = 'service_entry') AS entry,
                (SELECT MAX(d_end) FROM card_index WHERE card_id = c.id AND path = 'retirement') AS retired
           FROM card c JOIN card_type t ON t.id = c.card_type_id
          WHERE c.deleted_at IS NULL AND c.id IN (${marks(part.length)})`,
        part,
      )));
    }
    rows.sort((x, y) => (x.fold < y.fold ? -1 : x.fold > y.fold ? 1 : 0));
    const covers = await this.covers(rows.map((r) => r.id));
    return rows.map((r) => ({ cardId: r.id, name: r.name, typeKey: r.type_key, years: serviceYears(r.entry, r.retired), cover: covers.get(r.id) ?? null }));
  }

  async create(name: string, from?: { show: GraphShow; nodes: NodePlacement[] }): Promise<string> {
    const clean = cleanName(name);
    return this.db.transaction(async (tx) => {
      const id = this.ids();
      const now = this.clock();
      await tx.execute('INSERT INTO graph_layout (id, name, show, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [id, clean, JSON.stringify(from?.show ?? DEFAULT_GRAPH_SHOW), now, now]);
      if (from?.nodes.length) await this.writeNodes(tx, id, from.nodes);
      return id;
    });
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = cleanName(name);
    await this.db.execute('UPDATE graph_layout SET name = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [clean, this.clock(), id]);
  }

  /** Deletes the layout only; cards are never touched. */
  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.execute('UPDATE graph_layout SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
  }

  async setShow(id: string, show: GraphShow): Promise<void> {
    await this.db.execute('UPDATE graph_layout SET show = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [JSON.stringify(show), this.clock(), id]);
  }

  /**
   * Replaces the layout's cards with `nodes`. Nodes of deleted cards are kept as they were, so a
   * restored card comes back where it stood.
   */
  async saveNodes(id: string, nodes: NodePlacement[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [l] = await tx.query<{ id: string }>('SELECT id FROM graph_layout WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!l) throw new Error('Layout not found');
      const now = this.clock();
      const keep = nodes.map((n) => n.cardId);
      await tx.execute(
        `UPDATE graph_layout_node SET deleted_at = ?, updated_at = ?
          WHERE layout_id = ? AND deleted_at IS NULL
            AND card_id IN (SELECT id FROM card WHERE deleted_at IS NULL)
            ${keep.length ? `AND card_id NOT IN (${marks(keep.length)})` : ''}`,
        [now, now, id, ...keep],
      );
      await this.writeNodes(tx, id, nodes);
      await tx.execute('UPDATE graph_layout SET updated_at = ? WHERE id = ?', [now, id]);
    });
  }

  private async writeNodes(tx: SqlDriver, layoutId: string, nodes: NodePlacement[]): Promise<void> {
    const now = this.clock();
    for (let i = 0; i < nodes.length; i += CHUNK) {
      const part = nodes.slice(i, i + CHUNK);
      // A canvas can still list cards removed for good (e.g. deleted samples); those are skipped.
      // Soft-deleted cards still exist, so their nodes are kept for when they are restored.
      const exists = new Set((await tx.query<{ id: string }>(
        `SELECT id FROM card WHERE id IN (${marks(part.length)})`, part.map((n) => n.cardId),
      )).map((r) => r.id));
      const chunk = part.filter((n) => exists.has(n.cardId));
      if (!chunk.length) continue;
      const params: SqlValue[] = [];
      for (const n of chunk) params.push(this.ids(), layoutId, n.cardId, n.x, n.y, n.pinned ? 1 : 0, now, now);
      await tx.execute(
        `INSERT INTO graph_layout_node (id, layout_id, card_id, x, y, pinned, created_at, updated_at)
         VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}
         ON CONFLICT (layout_id, card_id) DO UPDATE SET
           x = excluded.x, y = excluded.y, pinned = excluded.pinned, deleted_at = NULL, updated_at = excluded.updated_at`,
        params,
      );
    }
  }

  /** Lines between the given cards, following the show settings (Phase 4 design §6.1). */
  async graphEdges(cardIds: string[], show: GraphShow): Promise<GraphEdge[]> {
    if (cardIds.length < 2) return [];
    const inIds = `(${marks(cardIds.length)})`;
    const edges: GraphEdge[] = [];
    if (show.categories.length) {
      const rows = await this.db.query<{ from_id: string; to_id: string; key: string; label: string; category: string }>(
        `SELECT r.from_card_id AS from_id, r.to_card_id AS to_id, t.key, t.label, t.category
           FROM relation r
           JOIN relation_type t ON t.id = r.relation_type_id AND t.deleted_at IS NULL
           JOIN card f ON f.id = r.from_card_id AND f.deleted_at IS NULL
           JOIN card d ON d.id = r.to_card_id AND d.deleted_at IS NULL
          WHERE r.deleted_at IS NULL AND r.from_card_id IN ${inIds} AND r.to_card_id IN ${inIds}
            AND t.category IN (${marks(show.categories.length)})`,
        [...cardIds, ...cardIds, ...show.categories],
      );
      for (const r of rows) {
        edges.push({
          id: `relation:${r.key}:${r.from_id}:${r.to_id}`, source: r.from_id, target: r.to_id, kind: 'relation',
          category: r.category as RelationCategory, typeKey: r.key, label: r.label,
        });
      }
    }
    if (show.sharedParts) {
      const paths = marks(PART_PATHS.length);
      const rows = await this.db.query<{ a: string; b: string; part_id: string; part_name: string }>(
        `SELECT DISTINCT mine.card_id AS a, theirs.card_id AS b, p.id AS part_id, p.name AS part_name
           FROM card_ref mine
           JOIN card_ref theirs ON theirs.target_card_id = mine.target_card_id AND theirs.card_id > mine.card_id
           JOIN card p ON p.id = mine.target_card_id AND p.deleted_at IS NULL
          WHERE mine.card_id IN ${inIds} AND theirs.card_id IN ${inIds}
            AND mine.field_path IN (${paths}) AND theirs.field_path IN (${paths})`,
        [...cardIds, ...cardIds, ...PART_PATHS, ...PART_PATHS],
      );
      for (const r of rows) {
        edges.push({ id: `shared:${r.part_id}:${r.a}:${r.b}`, source: r.a, target: r.b, kind: 'shared', label: `Shares ${r.part_name}` });
      }
    }
    if (show.links) {
      const rows = await this.db.query<{ a: string; b: string }>(
        `SELECT DISTINCT card_id AS a, target_card_id AS b FROM card_ref
          WHERE card_id IN ${inIds} AND target_card_id IN ${inIds} AND card_id <> target_card_id`,
        [...cardIds, ...cardIds],
      );
      for (const r of rows) edges.push({ id: `link:${r.a}:${r.b}`, source: r.a, target: r.b, kind: 'link', label: 'Links to' });
    }
    return edges.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  }

  /**
   * Cards up to `levels` steps away from `cardIds` along the visible kinds of line, nearest first,
   * at most `limit` of them; `leftOut` counts cards found but not returned.
   */
  async neighbours(cardIds: string[], levels: 1 | 2 | 3, show: GraphShow, limit = GRAPH_DROP_LIMIT): Promise<{ ids: string[]; leftOut: number }> {
    const seen = new Set(cardIds);
    const out: string[] = [];
    let frontier = [...cardIds];
    for (let level = 0; level < levels && frontier.length; level++) {
      const next = (await this.adjacent(frontier, show)).filter((id) => !seen.has(id));
      for (const id of next) seen.add(id);
      const room = limit - out.length;
      if (next.length > room) {
        out.push(...next.slice(0, room));
        return { ids: out, leftOut: next.length - room };
      }
      out.push(...next);
      frontier = next;
    }
    return { ids: out, leftOut: 0 };
  }

  /** Live cards one visible line away from any of `ids`, ordered by name. */
  private async adjacent(ids: string[], show: GraphShow): Promise<string[]> {
    const inIds = `(${marks(ids.length)})`;
    const parts: string[] = [];
    const params: SqlValue[] = [];
    if (show.categories.length) {
      const cats = marks(show.categories.length);
      parts.push(
        `SELECT r.to_card_id AS id FROM relation r JOIN relation_type t ON t.id = r.relation_type_id AND t.deleted_at IS NULL
          WHERE r.deleted_at IS NULL AND r.from_card_id IN ${inIds} AND t.category IN (${cats})`,
        `SELECT r.from_card_id AS id FROM relation r JOIN relation_type t ON t.id = r.relation_type_id AND t.deleted_at IS NULL
          WHERE r.deleted_at IS NULL AND r.to_card_id IN ${inIds} AND t.category IN (${cats})`,
      );
      params.push(...ids, ...show.categories, ...ids, ...show.categories);
    }
    if (show.sharedParts) {
      const paths = marks(PART_PATHS.length);
      parts.push(
        `SELECT theirs.card_id AS id FROM card_ref mine
           JOIN card_ref theirs ON theirs.target_card_id = mine.target_card_id AND theirs.card_id <> mine.card_id
           JOIN card p ON p.id = mine.target_card_id AND p.deleted_at IS NULL
          WHERE mine.card_id IN ${inIds} AND mine.field_path IN (${paths}) AND theirs.field_path IN (${paths})`,
      );
      params.push(...ids, ...PART_PATHS, ...PART_PATHS);
    }
    if (show.links) {
      parts.push(
        `SELECT target_card_id AS id FROM card_ref WHERE card_id IN ${inIds}`,
        `SELECT card_id AS id FROM card_ref WHERE target_card_id IN ${inIds}`,
      );
      params.push(...ids, ...ids);
    }
    if (!parts.length) return [];
    const rows = await this.db.query<{ id: string }>(
      `SELECT c.id FROM card c WHERE c.deleted_at IS NULL AND c.id IN (${parts.join(' UNION ')}) ORDER BY c.name_fold, c.id`,
      params,
    );
    return rows.map((r) => r.id);
  }
}
