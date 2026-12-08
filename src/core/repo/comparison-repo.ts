import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';

/** A saved comparison: a name and 1–4 card ids in column order. */
export type Comparison = { id: string; name: string; cardIds: string[] };

export const MAX_COMPARED = 4;

type Row = { id: string; name: string; card_ids: string };

function cleanName(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('A comparison needs a name');
  return clean;
}

function cleanCards(cardIds: string[]): string[] {
  const ids = [...new Set(cardIds)];
  if (ids.length < 1 || ids.length > MAX_COMPARED) throw new Error('A comparison holds 1 to 4 cards');
  return ids;
}

function parseIds(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const toComparison = (r: Row): Comparison => ({ id: r.id, name: r.name, cardIds: parseIds(r.card_ids) });

export class ComparisonRepo {
  constructor(private readonly db: SqlDriver, private readonly ids: IdGen, private readonly clock: Clock) {}

  async list(): Promise<Comparison[]> {
    const rows = await this.db.query<Row>('SELECT id, name, card_ids FROM comparison WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, id');
    return rows.map(toComparison);
  }

  async get(id: string): Promise<Comparison | null> {
    const [row] = await this.db.query<Row>('SELECT id, name, card_ids FROM comparison WHERE id = ? AND deleted_at IS NULL', [id]);
    return row ? toComparison(row) : null;
  }

  async create(name: string, cardIds: string[]): Promise<Comparison> {
    const clean = cleanName(name);
    const cards = cleanCards(cardIds);
    const id = this.ids();
    const now = this.clock();
    await this.db.execute('INSERT INTO comparison (id, name, card_ids, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [id, clean, JSON.stringify(cards), now, now]);
    return { id, name: clean, cardIds: cards };
  }

  async setCards(id: string, cardIds: string[]): Promise<void> {
    const cards = cleanCards(cardIds);
    await this.db.execute('UPDATE comparison SET card_ids = ?, updated_at = ? WHERE id = ?', [JSON.stringify(cards), this.clock(), id]);
  }

  async rename(id: string, name: string): Promise<void> {
    await this.db.execute('UPDATE comparison SET name = ?, updated_at = ? WHERE id = ?', [cleanName(name), this.clock(), id]);
  }

  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.execute('UPDATE comparison SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
  }

  async restore(id: string): Promise<void> {
    await this.db.execute('UPDATE comparison SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), id]);
  }
}
