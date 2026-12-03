import type { SqlDriver } from '../db/driver';
import type { Card, CardData } from '../domain/types';
import { collectCitations } from '../citations/cites';
import { extractRefs } from '../fields/refs';
import type { CardTypeRepo } from '../repo/card-type-repo';
import { buildIndexRows, type TargetInfo } from './index-builder';

/** Bump when indexing rules change; bootstrap then rebuilds the index once. */
export const INDEX_VERSION = 2;
export const INDEX_VERSION_SETTING = 'search_index_version';

/** Rows per multi-row INSERT (7 values each, well under SQLite's parameter limit). */
const BATCH = 200;

type CardRow = {
  id: string; type_key: string; name: string; data: string; cover_media_id: string | null; is_sample: number;
  card_type_id: string; created_at: string; updated_at: string; deleted_at: string | null;
};

async function loadCard(db: SqlDriver, id: string): Promise<Card | null> {
  const [r] = await db.query<CardRow>(
    `SELECT c.*, t.key AS type_key FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE c.id = ?`, [id],
  );
  if (!r) return null;
  return {
    id: r.id, typeId: r.card_type_id, typeKey: r.type_key, name: r.name, data: JSON.parse(r.data) as CardData,
    coverMediaId: r.cover_media_id, isSample: r.is_sample === 1, createdAt: r.created_at, updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

/** Ids of cards mentioned in rich text anywhere in the data. */
function mentionIds(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => mentionIds(v, out));
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (o.type === 'mention' && o.attrs && typeof o.attrs === 'object') {
      const id = (o.attrs as Record<string, unknown>).id;
      if (typeof id === 'string') out.add(id);
    }
    Object.values(o).forEach((v) => mentionIds(v, out));
  }
  return out;
}

/** Rewrites one card's card_ref, card_index, card_fts and citation_index rows. Use inside a transaction. */
export async function writeCardIndex(tx: SqlDriver, types: CardTypeRepo, cardId: string): Promise<void> {
  const card = await loadCard(tx, cardId);
  await tx.execute('DELETE FROM card_ref WHERE card_id = ?', [cardId]);
  await tx.execute('DELETE FROM card_index WHERE card_id = ?', [cardId]);
  await tx.execute('DELETE FROM card_fts WHERE card_id = ?', [cardId]);
  await tx.execute('DELETE FROM citation_index WHERE card_id = ?', [cardId]);
  if (!card) return;
  const type = await types.get(card.typeKey, tx);
  const refs = extractRefs(type, card.data);

  const targets = new Map<string, TargetInfo>();
  for (const id of new Set([...refs.map((r) => r.targetId), ...mentionIds(card.data)])) {
    const t = id === cardId ? card : await loadCard(tx, id);
    if (t) targets.set(id, { type: await types.get(t.typeKey, tx), card: t });
  }

  // Multi-row inserts: in the app every statement is one call to the Rust bridge.
  const unique = [...new Map(refs.map((r) => [`${r.fieldPath}\u0000${r.targetId}`, r])).values()];
  for (let i = 0; i < unique.length; i += BATCH) {
    const chunk = unique.slice(i, i + BATCH);
    await tx.execute(
      `INSERT INTO card_ref (card_id, field_path, target_card_id) VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}`,
      chunk.flatMap((r) => [cardId, r.fieldPath, r.targetId]),
    );
  }
  const { index, fts } = buildIndexRows(type, card, (id) => targets.get(id));
  for (let i = 0; i < index.length; i += BATCH) {
    const chunk = index.slice(i, i + BATCH);
    await tx.execute(
      `INSERT INTO card_index (card_id, path, row_key, num, key, d_start, d_end) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      chunk.flatMap((row) => [cardId, row.path, row.rowKey, row.num, row.key, row.dStart, row.dEnd]),
    );
  }
  await tx.execute('INSERT INTO card_fts (card_id, name, designations, body) VALUES (?, ?, ?, ?)', [cardId, fts.name, fts.designations, fts.body]);
  const cites = collectCitations(type, card.data);
  for (let i = 0; i < cites.length; i += BATCH) {
    const chunk = cites.slice(i, i + BATCH);
    await tx.execute(
      `INSERT INTO citation_index (card_id, path, row_key, source_id, location) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?)').join(', ')}`,
      chunk.flatMap((c) => [cardId, c.path, c.rowKey, c.sourceId, c.location]),
    );
  }
}

/** Re-indexes live cards that link to `cardId`, since they hold copies of its values. */
export async function reindexReferrers(tx: SqlDriver, types: CardTypeRepo, cardId: string): Promise<void> {
  const rows = await tx.query<{ card_id: string }>(
    `SELECT DISTINCT r.card_id FROM card_ref r JOIN card c ON c.id = r.card_id AND c.deleted_at IS NULL
      WHERE r.target_card_id = ? AND r.card_id <> ?`,
    [cardId, cardId],
  );
  for (const r of rows) await writeCardIndex(tx, types, r.card_id);
}

/** Rebuilds the whole index (all cards, including deleted ones, whose rows are kept). */
export async function rebuildAll(db: SqlDriver, types: CardTypeRepo): Promise<{ cards: number }> {
  return db.transaction(async (tx) => {
    const ids = await tx.query<{ id: string }>('SELECT id FROM card ORDER BY id');
    await tx.exec('DELETE FROM card_index; DELETE FROM card_fts; DELETE FROM citation_index;');
    for (const { id } of ids) await writeCardIndex(tx, types, id);
    return { cards: ids.length };
  });
}
