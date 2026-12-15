import type { SqlDriver } from '../db/driver';
import type { Clock } from '../ids';
import type { MediaStore } from '../media/store';
import type { CardTypeRepo } from '../repo/card-type-repo';
import type { MediaRepo } from '../repo/media-repo';
import type { ExclusiveLock } from '../library/lock';
import { writeCardIndex } from '../search/index-store';
import { foldText } from '../text';
import { KIND_SELECTS, TRASH_KINDS, groupOf, type TrashFilter, type TrashItem, type TrashKind, type TrashRef } from './kinds';

export { type TrashFilter, type TrashItem, type TrashKind, type TrashRef, type TrashGroup } from './kinds';

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

type Row = {
  kind: TrashKind; id: string; label: string; detail: string; deleted_at: string; type_key: string | null;
  sha256: string | null; ext: string | null; has_alpha: number | null; width: number | null; height: number | null;
};

/** Everything the owner deleted, kept until they restore it or delete it forever (Round D design §6). */
export class TrashRepo {
  constructor(
    private readonly db: SqlDriver,
    private readonly types: CardTypeRepo,
    private readonly store: MediaStore,
    private readonly clock: Clock,
    private readonly media: MediaRepo,
    private readonly lock: ExclusiveLock,
  ) {}

  private async rows(): Promise<Row[]> {
    const sql = TRASH_KINDS.map((k) => `SELECT '${k}' AS kind, * FROM (${KIND_SELECTS[k]})`).join(' UNION ALL ');
    return this.db.query<Row>(`${sql} ORDER BY deleted_at DESC, kind, label`);
  }

  async list(f: TrashFilter = {}): Promise<TrashItem[]> {
    const q = foldText(f.q ?? '').trim();
    const group = f.group ?? 'all';
    return (await this.rows())
      .filter((r) => group === 'all' || groupOf(r.kind) === group)
      .filter((r) => !q || foldText(r.label).includes(q))
      .map((r) => {
        const item: TrashItem = { kind: r.kind, id: r.id, label: r.label, detail: r.detail, deletedAt: r.deleted_at };
        if (r.type_key) item.typeKey = r.type_key;
        if (r.sha256 && r.ext) item.mediaUrl = this.store.url(r.sha256, r.ext, 'thumb', r.has_alpha === 1, r.width ?? 0, r.height ?? 0);
        return item;
      });
  }

  async count(): Promise<number> {
    const sql = TRASH_KINDS.map((k) => `SELECT COUNT(*) AS n FROM (${KIND_SELECTS[k]})`).join(' UNION ALL ');
    const rows = await this.db.query<{ n: number }>(sql);
    return rows.reduce((s, r) => s + r.n, 0);
  }

  /** Brings items back, with what was deleted along with them (same deleted_at), in one transaction. */
  async restore(items: TrashRef[]): Promise<void> {
    if (!items.length) return;
    await this.db.transaction(async (tx) => {
      const now = this.clock();
      const undelete = (table: string, id: string) =>
        tx.execute(`UPDATE ${table} SET deleted_at = NULL, updated_at = ? WHERE id = ?`, [now, id]);
      const restoreCard = async (id: string) => {
        const [c] = await tx.query<{ deleted_at: string | null }>('SELECT deleted_at FROM card WHERE id = ?', [id]);
        if (!c?.deleted_at) return;
        await undelete('card', id);
        await writeCardIndex(tx, this.types, id);
      };
      const withChildren = async (table: string, child: string, column: string, id: string) => {
        const [row] = await tx.query<{ deleted_at: string | null }>(`SELECT deleted_at FROM ${table} WHERE id = ?`, [id]);
        if (!row?.deleted_at) return;
        await tx.execute(`UPDATE ${child} SET deleted_at = NULL, updated_at = ? WHERE ${column} = ? AND deleted_at = ?`, [now, id, row.deleted_at]);
        await undelete(table, id);
      };
      for (const { kind, id } of items) {
        switch (kind) {
          case 'card':
            await restoreCard(id);
            break;
          case 'picture': {
            const [m] = await tx.query<{ card_id: string }>('SELECT card_id FROM card_media WHERE id = ?', [id]);
            if (!m) break;
            await restoreCard(m.card_id);
            await undelete('card_media', id);
            await tx.execute(
              'UPDATE card SET cover_media_id = ? WHERE id = ? AND (cover_media_id IS NULL OR cover_media_id NOT IN (SELECT id FROM card_media WHERE deleted_at IS NULL))',
              [id, m.card_id],
            );
            break;
          }
          case 'source': await undelete('source', id); break;
          case 'smart': await undelete('smart_collection', id); break;
          case 'comparison': await undelete('comparison', id); break;
          case 'layout': await undelete('graph_layout', id); break;
          case 'choiceList': await undelete('choice_list', id); break;
          case 'collection': await withChildren('collection', 'collection_card', 'collection_id', id); break;
          case 'tag': await withChildren('tag', 'card_tag', 'tag_id', id); break;
          case 'relationType': await withChildren('relation_type', 'relation', 'relation_type_id', id); break;
          case 'relation': {
            // A relation whose type was deleted later comes back with that type (and its relations).
            const [r] = await tx.query<{ relation_type_id: string }>('SELECT relation_type_id FROM relation WHERE id = ?', [id]);
            if (r) await withChildren('relation_type', 'relation', 'relation_type_id', r.relation_type_id);
            await undelete('relation', id);
            break;
          }
        }
      }
    });
  }

  /** What deleting these forever would affect, for the confirmation text. */
  async impact(items: TrashRef[]): Promise<TrashImpact> {
    const by = byKind(items);
    const cards = by.card;
    const pictureIds = new Set(by.picture);
    const extraPictures = cards.length
      ? (await this.db.query<{ id: string }>(`SELECT id FROM card_media WHERE card_id IN (${marks(cards.length)})`, cards))
          .filter((r) => !pictureIds.has(r.id)).length
      : 0;
    const linkedFrom = cards.length
      ? (await this.db.query<{ n: number }>(
          `SELECT COUNT(DISTINCT r.card_id) AS n FROM card_ref r JOIN card c ON c.id = r.card_id AND c.deleted_at IS NULL
            WHERE r.target_card_id IN (${marks(cards.length)}) AND r.card_id NOT IN (${marks(cards.length)})`, [...cards, ...cards],
        ))[0]!.n
      : 0;
    const citations = by.source.length
      ? (await this.db.query<{ n: number }>(
          `SELECT COUNT(*) AS n FROM citation_index ci JOIN card c ON c.id = ci.card_id AND c.deleted_at IS NULL
            WHERE ci.source_id IN (${marks(by.source.length)})`, by.source,
        ))[0]!.n
      : 0;
    const named = [...by.tag, ...by.collection];
    const smart = named.length
      ? (await this.db.query<{ query: string }>('SELECT query FROM smart_collection WHERE deleted_at IS NULL'))
          .filter((r) => named.some((id) => r.query.includes(`"${id}"`))).length
      : 0;
    return {
      cards: cards.length,
      pictures: pictureIds.size + extraPictures,
      other: items.length - cards.length - by.picture.length,
      linkedFrom,
      citations,
      smart,
    };
  }

  /**
   * Deletes items forever. What points at them stays and reads "Deleted card" / "Deleted source" /
   * "Deleted tag"; relations, gallery entries and memberships of a purged card go with it.
   */
  purge(items: TrashRef[]): Promise<void> {
    return this.lock.run(async () => {
      await this.purgeRows(items);
      await this.media.removeUnusedFiles();
    });
  }

  /** Deletes everything in the Trash forever. */
  empty(): Promise<void> {
    return this.lock.run(async () => {
      await this.purgeRows((await this.rows()).map((r) => ({ kind: r.kind, id: r.id })));
      await this.media.removeUnusedFiles();
    });
  }

  /** How much the Trash holds; bytes are the picture files only Trash items use. */
  async size(): Promise<{ items: number; mediaBytes: number }> {
    const [row] = await this.db.query<{ bytes: number | null }>(
      `SELECT SUM(m.bytes) AS bytes FROM media m
        WHERE EXISTS (SELECT 1 FROM card_media cm JOIN card c ON c.id = cm.card_id
                       WHERE cm.media_id = m.id AND (cm.deleted_at IS NOT NULL OR c.deleted_at IS NOT NULL))
          AND NOT EXISTS (SELECT 1 FROM card_media cm JOIN card c ON c.id = cm.card_id
                           WHERE cm.media_id = m.id AND cm.deleted_at IS NULL AND c.deleted_at IS NULL)`,
    );
    return { items: await this.count(), mediaBytes: row?.bytes ?? 0 };
  }

  private async purgeRows(items: TrashRef[]): Promise<void> {
    if (!items.length) return;
    const asked = byKind(items);
    await this.db.transaction(async (tx) => {
      // Only what is still in the Trash: a stale row (restored or undone since) is left alone.
      const by = Object.fromEntries(TRASH_KINDS.map((k) => [k, [] as string[]])) as Record<TrashKind, string[]>;
      for (const kind of TRASH_KINDS) {
        const ids = asked[kind];
        if (!ids.length) continue;
        const rows = await tx.query<{ id: string }>(`${IN_TRASH[kind]} AND x.id IN (${marks(ids.length)})`, ids);
        by[kind] = rows.map((r) => r.id);
      }
      const del = async (sql: string, ids: string[], times = 1) => {
        if (ids.length) await tx.execute(sql.replaceAll('(?)', `(${marks(ids.length)})`), Array.from({ length: times }, () => ids).flat());
      };
      // Pictures: their drawing goes and a card using one as cover gets none.
      const pictures = [...by.picture, ...(by.card.length
        ? (await tx.query<{ id: string }>(`SELECT id FROM card_media WHERE card_id IN (${marks(by.card.length)})`, by.card)).map((r) => r.id)
        : [])];
      await del('UPDATE card SET cover_media_id = NULL WHERE cover_media_id IN (?)', pictures);
      await del('DELETE FROM annotation WHERE card_media_id IN (?)', pictures);
      await del('DELETE FROM card_media WHERE id IN (?)', pictures);

      // Sources: citations keep the id ("Deleted source"); pictures naming it lose it.
      await del('UPDATE card_media SET source_id = NULL WHERE source_id IN (?)', by.source);
      await del('DELETE FROM source WHERE id IN (?)', by.source);

      // Cards: everything hanging off them; other cards keep their links and are re-indexed.
      if (by.card.length) {
        const cards = by.card;
        const referrers = (await tx.query<{ card_id: string }>(
          `SELECT DISTINCT card_id FROM card_ref WHERE target_card_id IN (${marks(cards.length)}) AND card_id NOT IN (${marks(cards.length)})`,
          [...cards, ...cards],
        )).map((r) => r.card_id);
        await del('DELETE FROM relation WHERE from_card_id IN (?) OR to_card_id IN (?)', cards, 2);
        await del('DELETE FROM graph_layout_node WHERE card_id IN (?)', cards);
        for (const table of ['card_index', 'card_fts', 'card_ref', 'citation_index', 'card_tag', 'collection_card']) {
          await del(`DELETE FROM ${table} WHERE card_id IN (?)`, cards);
        }
        await del('DELETE FROM card WHERE id IN (?)', cards);
        const gone = new Set(cards);
        for (const c of await tx.query<{ id: string; card_ids: string }>('SELECT id, card_ids FROM comparison')) {
          const ids = JSON.parse(c.card_ids) as unknown;
          if (!Array.isArray(ids) || !ids.some((id) => gone.has(id as string))) continue;
          await tx.execute('UPDATE comparison SET card_ids = ? WHERE id = ?', [JSON.stringify(ids.filter((id) => !gone.has(id as string))), c.id]);
        }
        for (const id of referrers) await writeCardIndex(tx, this.types, id);
      }

      await del('DELETE FROM collection_card WHERE collection_id IN (?)', by.collection);
      await del('DELETE FROM collection WHERE id IN (?)', by.collection);
      await del('DELETE FROM card_tag WHERE tag_id IN (?)', by.tag);
      await del('DELETE FROM tag WHERE id IN (?)', by.tag);
      await del('DELETE FROM smart_collection WHERE id IN (?)', by.smart);
      await del('DELETE FROM comparison WHERE id IN (?)', by.comparison);
      await del('DELETE FROM graph_layout_node WHERE layout_id IN (?)', by.layout);
      await del('DELETE FROM graph_layout WHERE id IN (?)', by.layout);
      await del('DELETE FROM relation WHERE id IN (?)', by.relation);
      await del('DELETE FROM relation WHERE relation_type_id IN (?)', by.relationType);
      await del('DELETE FROM relation_type WHERE id IN (?) AND is_builtin = 0', by.relationType);
      await del('DELETE FROM choice_item WHERE choice_list_id IN (?)', by.choiceList);
      await del('DELETE FROM choice_list WHERE id IN (?) AND is_builtin = 0', by.choiceList);
    });
  }
}

export type TrashImpact = { cards: number; pictures: number; other: number; linkedFrom: number; citations: number; smart: number };

/** `SELECT x.id …` of the items of each kind that are in the Trash (a picture also when its card is). */
const IN_TRASH: Record<TrashKind, string> = {
  card: 'SELECT x.id FROM card x WHERE x.deleted_at IS NOT NULL',
  picture: 'SELECT x.id FROM card_media x JOIN card c ON c.id = x.card_id WHERE (x.deleted_at IS NOT NULL OR c.deleted_at IS NOT NULL)',
  source: 'SELECT x.id FROM source x WHERE x.deleted_at IS NOT NULL',
  collection: 'SELECT x.id FROM collection x WHERE x.deleted_at IS NOT NULL',
  smart: 'SELECT x.id FROM smart_collection x WHERE x.deleted_at IS NOT NULL',
  tag: 'SELECT x.id FROM tag x WHERE x.deleted_at IS NOT NULL',
  comparison: 'SELECT x.id FROM comparison x WHERE x.deleted_at IS NOT NULL',
  layout: 'SELECT x.id FROM graph_layout x WHERE x.deleted_at IS NOT NULL',
  relation: 'SELECT x.id FROM relation x WHERE x.deleted_at IS NOT NULL',
  relationType: 'SELECT x.id FROM relation_type x WHERE x.deleted_at IS NOT NULL AND x.is_builtin = 0',
  choiceList: 'SELECT x.id FROM choice_list x WHERE x.deleted_at IS NOT NULL AND x.is_builtin = 0',
};

function byKind(items: TrashRef[]): Record<TrashKind, string[]> {
  const out = Object.fromEntries(TRASH_KINDS.map((k) => [k, [] as string[]])) as Record<TrashKind, string[]>;
  for (const i of items) if (!out[i.kind].includes(i.id)) out[i.kind].push(i.id);
  return out;
}
