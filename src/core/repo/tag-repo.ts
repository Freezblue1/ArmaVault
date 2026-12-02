import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';
import { foldText } from '../text';

export type Tag = { id: string; name: string; color: string };

/** Tag colours, taken in turn for new tags (olive, signal, rust, steel, slate, sand, maroon, teal). */
export const TAG_COLORS = ['#4a5a26', '#c99a06', '#9c4a22', '#3d5a73', '#59625d', '#a08c5b', '#7a2e3a', '#2f6f68'];

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export class TagRepo {
  constructor(private readonly db: SqlDriver, private readonly ids: IdGen, private readonly clock: Clock) {}

  async list(): Promise<Tag[]> {
    return this.db.query<Tag>('SELECT id, name, color FROM tag WHERE deleted_at IS NULL ORDER BY name_fold');
  }

  /** Creates a tag, or returns the live tag whose name matches ignoring case, accents and spaces. */
  async create(name: string, color?: string): Promise<Tag> {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A tag needs a name');
    return this.db.transaction(async (tx) => {
      const [existing] = await tx.query<Tag>('SELECT id, name, color FROM tag WHERE name_fold = ? AND deleted_at IS NULL', [foldText(clean)]);
      if (existing) return existing;
      const [{ n } = { n: 0 }] = await tx.query<{ n: number }>('SELECT COUNT(*) AS n FROM tag');
      const tag: Tag = { id: this.ids(), name: clean, color: color ?? TAG_COLORS[n % TAG_COLORS.length]! };
      const now = this.clock();
      await tx.execute('INSERT INTO tag (id, name, name_fold, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [tag.id, tag.name, foldText(clean), tag.color, now, now]);
      return tag;
    });
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A tag needs a name');
    await this.db.execute('UPDATE tag SET name = ?, name_fold = ?, updated_at = ? WHERE id = ?', [clean, foldText(clean), this.clock(), id]);
  }

  async recolor(id: string, color: string): Promise<void> {
    await this.db.execute('UPDATE tag SET color = ?, updated_at = ? WHERE id = ?', [color, this.clock(), id]);
  }

  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE tag SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
      await tx.execute('UPDATE card_tag SET deleted_at = ?, updated_at = ? WHERE tag_id = ? AND deleted_at IS NULL', [now, now, id]);
    });
  }

  async forCard(cardId: string): Promise<Tag[]> {
    return this.db.query<Tag>(
      `SELECT g.id, g.name, g.color FROM card_tag ct JOIN tag g ON g.id = ct.tag_id AND g.deleted_at IS NULL
        WHERE ct.card_id = ? AND ct.deleted_at IS NULL ORDER BY g.name_fold`,
      [cardId],
    );
  }

  async addToCards(tagId: string, cardIds: string[]): Promise<void> {
    if (!cardIds.length) return;
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      for (const cardId of new Set(cardIds)) {
        await tx.execute(
          `INSERT INTO card_tag (id, card_id, tag_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (card_id, tag_id) DO UPDATE SET deleted_at = NULL, updated_at = excluded.updated_at
           WHERE card_tag.deleted_at IS NOT NULL`,
          [this.ids(), cardId, tagId, now, now],
        );
      }
    });
  }

  async removeFromCard(tagId: string, cardId: string): Promise<void> {
    const now = this.clock();
    await this.db.execute(
      'UPDATE card_tag SET deleted_at = ?, updated_at = ? WHERE tag_id = ? AND card_id = ? AND deleted_at IS NULL',
      [now, now, tagId, cardId],
    );
  }

  /** Tags of many cards at once (for library tiles). */
  async forCards(cardIds: string[]): Promise<Record<string, Tag[]>> {
    if (!cardIds.length) return {};
    const rows = await this.db.query<Tag & { card_id: string }>(
      `SELECT ct.card_id, g.id, g.name, g.color FROM card_tag ct JOIN tag g ON g.id = ct.tag_id AND g.deleted_at IS NULL
        WHERE ct.deleted_at IS NULL AND ct.card_id IN (${marks(cardIds.length)}) ORDER BY g.name_fold`,
      cardIds,
    );
    const out: Record<string, Tag[]> = {};
    for (const r of rows) (out[r.card_id] ??= []).push({ id: r.id, name: r.name, color: r.color });
    return out;
  }
}
