import type { SqlDriver } from '../db/driver';
import type { Clock } from '../ids';
import type { MediaStore } from '../media/store';
import type { CardTypeRepo } from '../repo/card-type-repo';
import { writeCardIndex } from '../search/index-store';
import { foldText } from '../text';
import { KIND_SELECTS, TRASH_KINDS, groupOf, type TrashFilter, type TrashItem, type TrashKind, type TrashRef } from './kinds';

export { type TrashFilter, type TrashItem, type TrashKind, type TrashRef, type TrashGroup } from './kinds';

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
}
