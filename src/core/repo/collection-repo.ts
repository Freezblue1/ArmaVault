import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';

export type Collection = { id: string; name: string; count: number };

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export class CollectionRepo {
  constructor(private readonly db: SqlDriver, private readonly ids: IdGen, private readonly clock: Clock) {}

  async list(): Promise<Collection[]> {
    return this.db.query<Collection>(
      `SELECT k.id, k.name,
              (SELECT COUNT(*) FROM collection_card cc JOIN card c ON c.id = cc.card_id AND c.deleted_at IS NULL
                WHERE cc.collection_id = k.id AND cc.deleted_at IS NULL) AS count
         FROM collection k WHERE k.deleted_at IS NULL ORDER BY k.sort_order, k.name`,
    );
  }

  async create(name: string): Promise<Collection> {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A collection needs a name');
    const id = this.ids();
    const now = this.clock();
    const [{ next } = { next: 0 }] = await this.db.query<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM collection');
    await this.db.execute('INSERT INTO collection (id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, clean, next, now, now]);
    return { id, name: clean, count: 0 };
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A collection needs a name');
    await this.db.execute('UPDATE collection SET name = ?, updated_at = ? WHERE id = ?', [clean, this.clock(), id]);
  }

  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE collection SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
      await tx.execute('UPDATE collection_card SET deleted_at = ?, updated_at = ? WHERE collection_id = ? AND deleted_at IS NULL', [now, now, id]);
    });
  }

  async addCards(id: string, cardIds: string[]): Promise<void> {
    if (!cardIds.length) return;
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>(
        'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM collection_card WHERE collection_id = ?', [id],
      );
      let order = next;
      for (const cardId of new Set(cardIds)) {
        await tx.execute(
          `INSERT INTO collection_card (id, collection_id, card_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (collection_id, card_id) DO UPDATE SET deleted_at = NULL, updated_at = excluded.updated_at
           WHERE collection_card.deleted_at IS NOT NULL`,
          [this.ids(), id, cardId, order++, now, now],
        );
      }
    });
  }

  async removeCards(id: string, cardIds: string[]): Promise<void> {
    if (!cardIds.length) return;
    const now = this.clock();
    await this.db.execute(
      `UPDATE collection_card SET deleted_at = ?, updated_at = ?
        WHERE collection_id = ? AND card_id IN (${marks(cardIds.length)}) AND deleted_at IS NULL`,
      [now, now, id, ...cardIds],
    );
  }

  async forCard(cardId: string): Promise<Collection[]> {
    return this.db.query<Collection>(
      `SELECT k.id, k.name, 0 AS count FROM collection_card cc JOIN collection k ON k.id = cc.collection_id AND k.deleted_at IS NULL
        WHERE cc.card_id = ? AND cc.deleted_at IS NULL ORDER BY k.sort_order, k.name`,
      [cardId],
    );
  }
}
