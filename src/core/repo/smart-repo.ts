import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';
import type { LibraryQuery } from '../search/query-types';

export type SmartCollection = { id: string; name: string; query: LibraryQuery };

type Row = { id: string; name: string; query: string };
const toSmart = (r: Row): SmartCollection => ({ id: r.id, name: r.name, query: JSON.parse(r.query) as LibraryQuery });

export class SmartCollectionRepo {
  constructor(private readonly db: SqlDriver, private readonly ids: IdGen, private readonly clock: Clock) {}

  async list(): Promise<SmartCollection[]> {
    return (await this.db.query<Row>('SELECT id, name, query FROM smart_collection WHERE deleted_at IS NULL ORDER BY sort_order, name')).map(toSmart);
  }

  async get(id: string): Promise<SmartCollection | null> {
    const [r] = await this.db.query<Row>('SELECT id, name, query FROM smart_collection WHERE id = ? AND deleted_at IS NULL', [id]);
    return r ? toSmart(r) : null;
  }

  async save(name: string, query: LibraryQuery): Promise<SmartCollection> {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A smart collection needs a name');
    const id = this.ids();
    const now = this.clock();
    const [{ next } = { next: 0 }] = await this.db.query<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM smart_collection');
    await this.db.execute(
      'INSERT INTO smart_collection (id, name, query, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, clean, JSON.stringify(query), next, now, now],
    );
    return { id, name: clean, query };
  }

  async update(id: string, patch: { name?: string; query?: LibraryQuery }): Promise<void> {
    const current = await this.get(id);
    if (!current) throw new Error('Smart collection not found');
    const name = patch.name?.trim() || current.name;
    await this.db.execute('UPDATE smart_collection SET name = ?, query = ?, updated_at = ? WHERE id = ?',
      [name, JSON.stringify(patch.query ?? current.query), this.clock(), id]);
  }

  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.execute('UPDATE smart_collection SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
  }
}
