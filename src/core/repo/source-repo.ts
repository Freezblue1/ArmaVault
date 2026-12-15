import type { SqlDriver, SqlValue } from '../db/driver';
import type { Clock, IdGen } from '../ids';
import { foldText } from '../text';
import { fieldPathLabel, type CardRepo } from './card-repo';
import type { CitePath } from '../citations/cites';
import type { Card, Citation } from '../domain/types';
import type { CardTypeRepo } from './card-type-repo';

export const SOURCE_KINDS = ['book', 'website', 'video', 'document'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export type Source = {
  id: string;
  kind: SourceKind;
  title: string;
  author: string | null;
  publisher: string | null;
  year: number | null;
  url: string | null;
  notes: string | null;
  deleted: boolean;
};

export type SourceInput = {
  kind: SourceKind;
  title: string;
  author?: string | null;
  publisher?: string | null;
  year?: number | null;
  url?: string | null;
  notes?: string | null;
};

/** One use of a source: a field or cell citation, a citation in rich text, or an image's source. */
export type CitedBy = {
  cardId: string;
  cardName: string;
  path: string;
  rowKey: string | null;
  label: string;
  location: 'field' | 'text' | 'image';
};

type SourceRow = {
  id: string; kind: SourceKind; title: string; author: string | null; publisher: string | null; year: number | null;
  url: string | null; notes: string | null; deleted_at: string | null;
};

const toSource = (r: SourceRow): Source => ({
  id: r.id, kind: r.kind, title: r.title, author: r.author, publisher: r.publisher, year: r.year, url: r.url,
  notes: r.notes, deleted: r.deleted_at !== null,
});

const COLS = 'id, kind, title, author, publisher, year, url, notes, deleted_at';
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const text = (s: string | null | undefined): string | null => (typeof s === 'string' && s.trim() ? s.trim() : null);

/** Field and text citations on live cards. */
/** One row per place (field, cell or text) on a live card, as the Cited by list shows them. */
const FIELD_USES = `SELECT DISTINCT ci.source_id, ci.card_id, ci.path, ci.row_key, ci.location FROM citation_index ci
                      JOIN card c ON c.id = ci.card_id AND c.deleted_at IS NULL`;
/** Live images on live cards that name a source. */
const IMAGE_USES = `SELECT m.source_id, m.card_id, 'image', m.id, 'image' FROM card_media m JOIN card c ON c.id = m.card_id AND c.deleted_at IS NULL
                     WHERE m.deleted_at IS NULL AND m.source_id IS NOT NULL`;

/** Books, websites, videos and documents that card values cite (Phase 5 design §8). */
export class SourceRepo {
  constructor(
    private readonly db: SqlDriver,
    private readonly types: CardTypeRepo,
    private readonly ids: IdGen,
    private readonly clock: Clock,
    private readonly cards?: CardRepo,
  ) {}

  /**
   * Creates a source and cites it on a card in one transaction (Round D §8.10): if the citation
   * can't be saved, the new source isn't kept either. `cites` builds the spot's full list.
   */
  async createAndCite(cardId: string, at: CitePath, input: SourceInput, cites: (sourceId: string) => Citation[]): Promise<Card> {
    if (!this.cards) throw new Error('createAndCite needs the card repository');
    this.clean(input);
    return this.cards.setCitations(cardId, at, async (tx) => cites((await this.create(input, tx)).id));
  }

  private clean(input: SourceInput): Omit<Source, 'id' | 'deleted'> {
    if (!SOURCE_KINDS.includes(input.kind)) throw new Error(`Unknown source kind: ${String(input.kind)}`);
    const title = text(input.title);
    if (!title) throw new Error('A source needs a title');
    const year = input.year ?? null;
    if (year !== null && !Number.isInteger(year)) throw new Error('The year must be a whole number');
    return {
      kind: input.kind, title, author: text(input.author), publisher: text(input.publisher), year,
      url: text(input.url), notes: text(input.notes),
    };
  }

  /** Live sources, by title, with how often each is used; `q` matches title or author. */
  async list(q?: string): Promise<(Source & { usage: number })[]> {
    const params: SqlValue[] = [];
    let where = 's.deleted_at IS NULL';
    const fq = q ? foldText(q) : '';
    if (fq) {
      where += " AND s.fold LIKE ? ESCAPE '\\'";
      params.push(`%${escapeLike(fq)}%`);
    }
    const rows = await this.db.query<SourceRow & { usage: number }>(
      `SELECT ${COLS.split(', ').map((c) => `s.${c}`).join(', ')},
              (SELECT COUNT(*) FROM (${FIELD_USES} UNION ALL ${IMAGE_USES}) u WHERE u.source_id = s.id) AS usage
         FROM source s WHERE ${where} ORDER BY lower(s.title), s.id`,
      params,
    );
    return rows.map((r) => ({ ...toSource(r), usage: r.usage }));
  }

  /** A source, deleted or not (citations to deleted sources still show them). */
  async get(id: string): Promise<Source | null> {
    const [row] = await this.db.query<SourceRow>(`SELECT ${COLS} FROM source WHERE id = ?`, [id]);
    return row ? toSource(row) : null;
  }

  /** The live source with exactly this URL (the import reuses its sources). */
  async findByUrl(url: string, db: SqlDriver = this.db): Promise<Source | null> {
    const [row] = await db.query<SourceRow>(`SELECT ${COLS} FROM source WHERE url = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, [url]);
    return row ? toSource(row) : null;
  }

  async create(input: SourceInput, tx?: SqlDriver): Promise<Source> {
    const s = this.clean(input);
    const id = this.ids();
    const now = this.clock();
    if (tx) {
      await tx.execute(
        `INSERT INTO source (id, kind, title, author, publisher, year, url, notes, fold, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, s.kind, s.title, s.author, s.publisher, s.year, s.url, s.notes, foldText(`${s.title} ${s.author ?? ''}`), now, now],
      );
      return { id, ...s, deleted: false };
    }
    await this.db.execute(
      `INSERT INTO source (id, kind, title, author, publisher, year, url, notes, fold, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, s.kind, s.title, s.author, s.publisher, s.year, s.url, s.notes, foldText(`${s.title} ${s.author ?? ''}`), now, now],
    );
    return (await this.get(id))!;
  }

  async update(id: string, patch: Partial<SourceInput>): Promise<Source> {
    const current = await this.get(id);
    if (!current) throw new Error(`Source not found: ${id}`);
    const s = this.clean({ ...current, ...patch });
    await this.db.execute(
      `UPDATE source SET kind = ?, title = ?, author = ?, publisher = ?, year = ?, url = ?, notes = ?, fold = ?, updated_at = ? WHERE id = ?`,
      [s.kind, s.title, s.author, s.publisher, s.year, s.url, s.notes, foldText(`${s.title} ${s.author ?? ''}`), this.clock(), id],
    );
    return (await this.get(id))!;
  }

  /** Soft delete: citations keep the id and show "(deleted source)". */
  async remove(id: string): Promise<void> {
    const now = this.clock();
    await this.db.execute('UPDATE source SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
  }

  async restore(id: string): Promise<void> {
    await this.db.execute('UPDATE source SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), id]);
  }

  /** How many citations and images on live cards use this source. */
  async usage(id: string): Promise<number> {
    const [row] = await this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM (${FIELD_USES} UNION ALL ${IMAGE_USES}) u WHERE u.source_id = ?`, [id],
    );
    return row?.n ?? 0;
  }

  /** Where this source is used on live cards, by card name then field. */
  async citedBy(id: string): Promise<CitedBy[]> {
    const rows = await this.db.query<{ card_id: string; card_name: string; type_key: string; path: string; row_key: string | null; location: 'field' | 'text' }>(
      `SELECT DISTINCT ci.card_id, c.name AS card_name, t.key AS type_key, ci.path, ci.row_key, ci.location, c.name_fold
         FROM citation_index ci
         JOIN card c ON c.id = ci.card_id AND c.deleted_at IS NULL
         JOIN card_type t ON t.id = c.card_type_id
        WHERE ci.source_id = ?
        ORDER BY c.name_fold, ci.card_id, ci.path, ci.row_key`,
      [id],
    );
    const out: CitedBy[] = [];
    for (const r of rows) {
      const type = await this.types.get(r.type_key);
      out.push({ cardId: r.card_id, cardName: r.card_name, path: r.path, rowKey: r.row_key, label: fieldPathLabel(type, r.path), location: r.location });
    }
    const images = await this.db.query<{ id: string; card_id: string; card_name: string; caption: string | null; n: number }>(
      `SELECT m.id, m.card_id, c.name AS card_name, m.caption,
              (SELECT COUNT(*) FROM card_media o WHERE o.card_id = m.card_id AND o.deleted_at IS NULL
                  AND (o.sort < m.sort OR (o.sort = m.sort AND o.id <= m.id))) AS n
         FROM card_media m JOIN card c ON c.id = m.card_id AND c.deleted_at IS NULL
        WHERE m.source_id = ? AND m.deleted_at IS NULL
        ORDER BY c.name_fold, m.card_id, m.sort`,
      [id],
    );
    for (const m of images) {
      out.push({ cardId: m.card_id, cardName: m.card_name, path: 'image', rowKey: m.id, label: m.caption?.trim() || `Image ${m.n}`, location: 'image' });
    }
    return out;
  }
}
