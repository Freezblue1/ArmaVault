import { ExclusiveLock } from '../library/lock';
import type { AnnotationShape } from '../annotation/shapes';
import type { SqlDriver, SqlValue } from '../db/driver';
import { isValidFuzzy } from '../domain/fuzzy-date';
import type { FuzzyDate } from '../domain/types';
import type { Clock, IdGen } from '../ids';
import type { MediaInfo, MediaStore } from '../media/store';

/** One picture in a card's gallery (a `card_media` row and its file). */
export type CardImage = {
  id: string;
  mediaId: string;
  caption: string;
  credit: string;
  date: FuzzyDate | null;
  license: string;
  licenseUrl: string;
  sourceId: string | null;
  width: number;
  height: number;
  thumb: string;
  view: string;
  original: string;
  isCover: boolean;
  annotated: boolean;
};

export type CardCover = { thumb: string };

export type ImagePatch = Partial<{
  caption: string | null; credit: string | null; date: FuzzyDate | null; license: string | null;
  licenseUrl: string | null; sourceId: string | null;
}>;

export class MediaError extends Error {
  constructor(public readonly code: 'duplicate' | 'refused', message: string) {
    super(message);
    this.name = 'MediaError';
  }
}

const CHUNK = 500;
const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

type ImageRow = {
  id: string; media_id: string; caption: string | null; credit: string | null; date: string | null; license: string | null;
  license_url: string | null; source_id: string | null; sort: number; sha256: string; ext: string; width: number;
  height: number; has_alpha: number; is_cover: number; annotated: number;
};

const IMAGE_SELECT = `SELECT m.id, m.media_id, m.caption, m.credit, m.date, m.license, m.license_url, m.source_id, m.sort,
    f.sha256, f.ext, f.width, f.height, f.has_alpha,
    (c.cover_media_id = m.id) AS is_cover,
    EXISTS (SELECT 1 FROM annotation a WHERE a.card_media_id = m.id AND a.shapes <> '[]') AS annotated
  FROM card_media m JOIN media f ON f.id = m.media_id JOIN card c ON c.id = m.card_id`;

const text = (s: string | null | undefined): string | null => (typeof s === 'string' && s.trim() ? s.trim() : null);

/** Galleries, covers and annotations (Phase 5 design §6.1). */
export type Removed = { wasCover: boolean; coverAfter: string | null };

export class MediaRepo {
  /**
   * Imports run side by side (decoding is the slow part); cleanup runs alone, after the imports in
   * progress and before new ones, so it never deletes a file an import just wrote. Each import's
   * database step runs one at a time (`queue`).
   */
  private queue: Promise<unknown> = Promise.resolve();
  private importing = 0;
  private cleaning: Promise<void> | null = null;
  private drained: (() => void) | null = null;

  constructor(
    private readonly db: SqlDriver,
    private readonly store: MediaStore,
    private readonly ids: IdGen,
    private readonly clock: Clock,
    private readonly lock: ExclusiveLock = new ExclusiveLock(),
  ) {}

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async shared<T>(fn: () => Promise<T>): Promise<T> {
    while (this.cleaning) await this.cleaning;
    this.importing++;
    try {
      return await fn();
    } finally {
      if (--this.importing === 0) this.drained?.();
    }
  }

  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    while (this.cleaning) await this.cleaning;
    let release!: () => void;
    this.cleaning = new Promise<void>((r) => (release = r));
    try {
      if (this.importing > 0) await new Promise<void>((r) => (this.drained = r));
      this.drained = null;
      return await fn();
    } finally {
      this.cleaning = null;
      release();
    }
  }

  private toImage(r: ImageRow): CardImage {
    const url = (size: 'thumb' | 'view' | 'original') => this.store.url(r.sha256, r.ext, size, r.has_alpha === 1, r.width, r.height);
    return {
      id: r.id, mediaId: r.media_id, caption: r.caption ?? '', credit: r.credit ?? '',
      date: r.date ? (JSON.parse(r.date) as FuzzyDate) : null, license: r.license ?? '', licenseUrl: r.license_url ?? '',
      sourceId: r.source_id, width: r.width, height: r.height, thumb: url('thumb'), view: url('view'), original: url('original'),
      isCover: r.is_cover === 1, annotated: r.annotated === 1,
    };
  }

  /** Cover thumbnails for these cards (cards without a live cover image are left out). */
  async covers(cardIds: string[]): Promise<Map<string, CardCover>> {
    const out = new Map<string, CardCover>();
    for (let i = 0; i < cardIds.length; i += CHUNK) {
      const part = cardIds.slice(i, i + CHUNK);
      const rows = await this.db.query<{ card_id: string; sha256: string; ext: string; width: number; height: number; has_alpha: number }>(
        `SELECT c.id AS card_id, f.sha256, f.ext, f.width, f.height, f.has_alpha
           FROM card c JOIN card_media m ON m.id = c.cover_media_id AND m.deleted_at IS NULL JOIN media f ON f.id = m.media_id
          WHERE c.id IN (${marks(part.length)})`,
        part,
      );
      for (const r of rows) out.set(r.card_id, { thumb: this.store.url(r.sha256, r.ext, 'thumb', r.has_alpha === 1, r.width, r.height) });
    }
    return out;
  }

  /** The card's live images in gallery order. */
  async forCard(cardId: string): Promise<CardImage[]> {
    const rows = await this.db.query<ImageRow>(`${IMAGE_SELECT} WHERE m.card_id = ? AND m.deleted_at IS NULL ORDER BY m.sort, m.id`, [cardId]);
    return rows.map((r) => this.toImage(r));
  }

  private async one(id: string): Promise<CardImage> {
    const [row] = await this.db.query<ImageRow>(`${IMAGE_SELECT} WHERE m.id = ?`, [id]);
    if (!row) throw new Error(`Image not found: ${id}`);
    return this.toImage(row);
  }

  private async entry(id: string, db: SqlDriver = this.db): Promise<{ card_id: string; sort: number; deleted_at: string | null }> {
    const [row] = await db.query<{ card_id: string; sort: number; deleted_at: string | null }>(
      'SELECT card_id, sort, deleted_at FROM card_media WHERE id = ?', [id],
    );
    if (!row) throw new Error(`Image not found: ${id}`);
    return row;
  }

  /** Makes `id` the cover when the card has no live cover image. */
  private async coverIfNone(tx: SqlDriver, cardId: string, id: string): Promise<void> {
    await tx.execute(
      `UPDATE card SET cover_media_id = ? WHERE id = ? AND (cover_media_id IS NULL
          OR cover_media_id NOT IN (SELECT id FROM card_media WHERE card_id = ? AND deleted_at IS NULL))`,
      [id, cardId, cardId],
    );
  }

  /**
   * Imports a picture into a card's gallery. The same picture already in this gallery is refused;
   * one that was removed comes back with its details and place. The first image becomes the cover.
   */
  add(cardId: string, input: { path: string } | { bytes: Uint8Array; nameHint?: string }): Promise<CardImage> {
    return this.shared(async () => {
      const [card] = await this.db.query<{ id: string }>('SELECT id FROM card WHERE id = ? AND deleted_at IS NULL', [cardId]);
      if (!card) throw new Error(`Card not found: ${cardId}`);
      let info: MediaInfo;
      try {
        info = 'path' in input ? await this.store.importFile(input.path) : await this.store.importBytes(input.bytes, input.nameHint);
      } catch (e) {
        throw new MediaError('refused', e instanceof Error ? e.message : String(e));
      }
      const id = await this.serial(() => this.db.transaction(async (tx) => {
        const now = this.clock();
        let [media] = await tx.query<{ id: string }>('SELECT id FROM media WHERE sha256 = ?', [info.sha256]);
        if (!media) {
          media = { id: this.ids() };
          await tx.execute(
            `INSERT INTO media (id, sha256, ext, mime, width, height, bytes, has_alpha, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [media.id, info.sha256, info.ext, info.mime, info.width, info.height, info.bytes, info.hasAlpha ? 1 : 0, now, now],
          );
        }
        const existing = await tx.query<{ id: string; deleted_at: string | null }>(
          'SELECT id, deleted_at FROM card_media WHERE card_id = ? AND media_id = ? ORDER BY deleted_at IS NOT NULL, updated_at DESC', [cardId, media.id],
        );
        if (existing.some((e) => e.deleted_at === null)) throw new MediaError('duplicate', 'Already in this gallery');
        let entryId: string;
        if (existing[0]) {
          entryId = existing[0].id;
          await tx.execute('UPDATE card_media SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now, entryId]);
        } else {
          entryId = this.ids();
          const [max] = await tx.query<{ s: number | null }>('SELECT MAX(sort) AS s FROM card_media WHERE card_id = ?', [cardId]);
          await tx.execute(
            'INSERT INTO card_media (id, card_id, media_id, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            [entryId, cardId, media.id, (max?.s ?? 0) + 1, now, now],
          );
        }
        await this.coverIfNone(tx, cardId, entryId);
        return entryId;
      }));
      return this.one(id);
    });
  }

  async update(id: string, patch: ImagePatch): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    const set = (col: string, v: SqlValue) => {
      sets.push(`${col} = ?`);
      params.push(v);
    };
    if ('caption' in patch) set('caption', text(patch.caption));
    if ('credit' in patch) set('credit', text(patch.credit));
    if ('license' in patch) set('license', text(patch.license));
    if ('licenseUrl' in patch) set('license_url', text(patch.licenseUrl));
    if ('sourceId' in patch) set('source_id', patch.sourceId || null);
    if ('date' in patch) {
      if (patch.date && !isValidFuzzy(patch.date)) throw new Error('Invalid date');
      set('date', patch.date ? JSON.stringify(patch.date) : null);
    }
    if (!sets.length) return;
    await this.entry(id);
    await this.db.execute(`UPDATE card_media SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [...params, this.clock(), id]);
  }

  /** Puts an image before another one, or at the end with `null`. Writes one row unless the gaps ran out. */
  async move(id: string, beforeId: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      const me = await this.entry(id, tx);
      const live = await tx.query<{ id: string; sort: number }>(
        'SELECT id, sort FROM card_media WHERE card_id = ? AND deleted_at IS NULL AND id <> ? ORDER BY sort, id', [me.card_id, id],
      );
      const at = beforeId === null ? live.length : live.findIndex((r) => r.id === beforeId);
      if (at < 0) throw new Error(`Image not found: ${beforeId}`);
      const lo = live[at - 1]?.sort;
      const hi = live[at]?.sort;
      let sort = lo === undefined ? (hi === undefined ? 1 : hi - 1) : hi === undefined ? lo + 1 : (lo + hi) / 2;
      if (lo !== undefined && hi !== undefined && !(sort > lo && sort < hi)) {
        // Squeezed too often: renumber everything, leaving a slot for this one.
        const order = [...live.slice(0, at).map((r) => r.id), id, ...live.slice(at).map((r) => r.id)];
        for (const [i, rid] of order.entries()) await tx.execute('UPDATE card_media SET sort = ? WHERE id = ?', [i + 1, rid]);
        sort = at + 1;
      }
      await tx.execute('UPDATE card_media SET sort = ?, updated_at = ? WHERE id = ?', [sort, this.clock(), id]);
    });
  }

  /**
   * Soft-deletes; a removed cover passes to the next image (or the one before, or none).
   * `coverAfter` is the cover the removal left, for `undoRemove`.
   */
  async remove(id: string): Promise<Removed> {
    return this.db.transaction(async (tx) => {
      const me = await this.entry(id, tx);
      const now = this.clock();
      await tx.execute('UPDATE card_media SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
      const [card] = await tx.query<{ cover_media_id: string | null }>('SELECT cover_media_id FROM card WHERE id = ?', [me.card_id]);
      const wasCover = card?.cover_media_id === id;
      if (wasCover) {
        const [next] = await tx.query<{ id: string }>(
          `SELECT id FROM card_media WHERE card_id = ? AND deleted_at IS NULL
            ORDER BY (sort < ?), CASE WHEN sort < ? THEN -sort ELSE sort END, id LIMIT 1`,
          [me.card_id, me.sort, me.sort],
        );
        await tx.execute('UPDATE card SET cover_media_id = ? WHERE id = ?', [next?.id ?? null, me.card_id]);
        return { wasCover, coverAfter: next?.id ?? null };
      }
      return { wasCover, coverAfter: card?.cover_media_id ?? null };
    });
  }

  /**
   * Undo for `remove`: brings the image back and, if it was the cover, makes it the cover again
   * only while the cover is still the one the removal left (a cover picked since stays).
   */
  async undoRemove(id: string, removed: Removed): Promise<void> {
    await this.db.transaction(async (tx) => {
      const me = await this.entry(id, tx);
      await tx.execute('UPDATE card_media SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), id]);
      if (removed.wasCover) {
        await tx.execute('UPDATE card SET cover_media_id = ? WHERE id = ? AND cover_media_id IS ?', [id, me.card_id, removed.coverAfter]);
      }
      await this.coverIfNone(tx, me.card_id, id);
    });
  }

  async restore(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const me = await this.entry(id, tx);
      await tx.execute('UPDATE card_media SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), id]);
      await this.coverIfNone(tx, me.card_id, id);
    });
  }

  async setCover(cardId: string, id: string | null): Promise<void> {
    if (id !== null) {
      const me = await this.entry(id);
      if (me.card_id !== cardId || me.deleted_at !== null) throw new Error(`Image ${id} is not in this gallery`);
    }
    await this.db.execute('UPDATE card SET cover_media_id = ? WHERE id = ?', [id, cardId]);
  }

  async annotation(id: string): Promise<AnnotationShape[]> {
    const [row] = await this.db.query<{ shapes: string }>('SELECT shapes FROM annotation WHERE card_media_id = ?', [id]);
    return row ? (JSON.parse(row.shapes) as AnnotationShape[]) : [];
  }

  async saveAnnotation(id: string, shapes: AnnotationShape[]): Promise<void> {
    await this.entry(id);
    const now = this.clock();
    await this.db.execute(
      `INSERT INTO annotation (id, card_media_id, shapes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (card_media_id) DO UPDATE SET shapes = excluded.shapes, updated_at = excluded.updated_at, deleted_at = NULL`,
      [this.ids(), id, JSON.stringify(shapes), now, now],
    );
  }

  /**
   * Deletes files (and their `media` rows) that no gallery entry uses any more, plus stray files with
   * no row. Removed pictures stay in the Trash until the owner deletes them forever (Round D §6).
   * Waits while a backup holds the maintenance lock. Returns how many files were deleted.
   */
  cleanup(): Promise<{ removed: number }> {
    return this.lock.run(() => this.removeUnusedFiles());
  }

  /** `cleanup` for callers that already hold the maintenance lock (Delete forever, Empty Trash). */
  removeUnusedFiles(): Promise<{ removed: number }> {
    return this.exclusive(async () => {
      const unused = await this.db.transaction(async (tx) => {
        const rows = await tx.query<{ id: string; sha256: string; ext: string }>(
          'SELECT id, sha256, ext FROM media WHERE id NOT IN (SELECT media_id FROM card_media)',
        );
        for (let i = 0; i < rows.length; i += CHUNK) {
          const part = rows.slice(i, i + CHUNK);
          await tx.execute(`DELETE FROM media WHERE id IN (${marks(part.length)})`, part.map((r) => r.id));
        }
        return rows;
      });
      const known = new Set((await this.db.query<{ sha256: string }>('SELECT sha256 FROM media')).map((r) => r.sha256));
      const doomed = new Map(unused.map((r) => [r.sha256, r.ext]));
      for (const f of await this.store.listFiles()) if (!known.has(f.sha256)) doomed.set(f.sha256, f.ext);
      let removed = 0;
      for (const [sha, ext] of doomed) {
        await this.store.removeFile(sha, ext);
        removed++;
      }
      return { removed };
    });
  }
}
