import type { SqlDriver } from '../db/driver';
import { parseFuzzy } from '../domain/fuzzy-date';
import { isRowsConfig, type CardData, type ChoiceConfig, type ColumnDef, type FieldValue } from '../domain/types';
import { findField } from '../fields/normalize';
import type { Repositories } from '../repo';
import type { CardTypeRepo } from '../repo/card-type-repo';
import { writeCardIndex } from '../search/index-store';
import { foldText } from '../text';
import { SAMPLE_CARDS, SAMPLE_RELATIONS, type SampleRow, type SampleValue } from './sample-data';

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');
const asText = (v: SampleValue): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : JSON.stringify(v));

export async function countSamples(db: SqlDriver): Promise<number> {
  const [r] = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM card WHERE is_sample = 1');
  return r?.n ?? 0;
}

/** Adds the sample cards (skipped entirely if any sample card already exists). */
export async function loadSamples(repos: Repositories, db: SqlDriver): Promise<{ created: number; vehicles: number }> {
  if ((await countSamples(db)) > 0) return { created: 0, vehicles: 0 };
  const idOf = new Map<string, string>();

  const choiceKey = async (def: ColumnDef, typeKey: string, label: string): Promise<string> => {
    const listKey = repos.choices.listKeyFor(def, typeKey);
    const existing = (await repos.choices.items(listKey)).find((i) => foldText(i.label) === foldText(label));
    if (existing) return existing.key;
    const item = await repos.choices.quickAdd(listKey, label);
    await db.execute('UPDATE choice_item SET is_sample = 1 WHERE id = ?', [item.id]);
    return item.key;
  };

  const convert = async (def: ColumnDef, typeKey: string, value: SampleValue): Promise<FieldValue | undefined> => {
    switch (def.kind) {
      case 'date': {
        const d = parseFuzzy(asText(value));
        if (!d) throw new Error(`Bad sample date for ${def.key}: ${asText(value)}`);
        return { v: d };
      }
      case 'choice': {
        const multi = Boolean((def.config as ChoiceConfig).multi);
        const labels = Array.isArray(value) ? (value as string[]) : [asText(value)];
        const keys: string[] = [];
        for (const l of labels) keys.push(await choiceKey(def, typeKey, l));
        return { v: multi ? keys : keys[0] };
      }
      case 'reference': {
        const ref = asText(value).replace(/^@/, '');
        const id = idOf.get(ref);
        if (!id) throw new Error(`Sample reference to unknown card ${ref}`);
        return { v: id };
      }
      case 'rows': {
        if (!isRowsConfig(def.config)) return undefined;
        const rows = [];
        for (const raw of value as SampleRow[]) {
          const row: Record<string, FieldValue> = {};
          for (const [k, v] of Object.entries(raw)) {
            const col = def.config.columns.find((c) => c.key === k);
            if (!col) throw new Error(`Sample row column ${def.key}.${k} does not exist`);
            const fv = await convert(col, typeKey, v);
            if (fv) row[k] = fv;
          }
          rows.push(row);
        }
        return { v: rows };
      }
      case 'text':
        return { v: value };
      default:
        return { v: value };
    }
  };

  for (const sc of SAMPLE_CARDS) {
    const type = await repos.cardTypes.get(sc.typeKey);
    const data: CardData = {};
    for (const [k, v] of Object.entries(sc.data)) {
      const def = findField(type, k);
      if (!def) throw new Error(`Sample field ${sc.typeKey}.${k} does not exist`);
      const fv = await convert(def, sc.typeKey, v);
      if (fv) data[k] = fv;
    }
    const card = await repos.cards.create({ typeKey: sc.typeKey, name: sc.name, data, isSample: true });
    idOf.set(sc.key, card.id);
  }
  for (const r of SAMPLE_RELATIONS) {
    const fromId = idOf.get(r.from);
    const toId = idOf.get(r.to);
    if (!fromId || !toId) throw new Error(`Sample relation refers to unknown card ${!fromId ? r.from : r.to}`);
    await repos.relations.add({ typeKey: r.type, fromId, toId, isSample: true });
  }
  return { created: SAMPLE_CARDS.length, vehicles: SAMPLE_CARDS.filter((s) => s.typeKey === 'tank' || s.typeKey === 'aircraft').length };
}

/**
 * Permanently removes every sample card with its index, links, tags and collection entries.
 * Sample-created choice items are removed only when no remaining card uses them. Remaining
 * cards that linked to a sample card are re-indexed (their copied values are dropped).
 */
export async function deleteSamples(db: SqlDriver, types: CardTypeRepo): Promise<{ deleted: number }> {
  return db.transaction(async (tx) => {
    const ids = (await tx.query<{ id: string }>('SELECT id FROM card WHERE is_sample = 1')).map((r) => r.id);
    if (!ids.length) return { deleted: 0 };
    const inIds = `(${marks(ids.length)})`;
    const referrers = (await tx.query<{ card_id: string }>(
      `SELECT DISTINCT card_id FROM card_ref WHERE target_card_id IN ${inIds} AND card_id NOT IN ${inIds}`, [...ids, ...ids],
    )).map((r) => r.card_id);

    // Relations touching a sample card cannot outlive it (they would point at nothing).
    await tx.execute(`DELETE FROM relation WHERE is_sample = 1 OR from_card_id IN ${inIds} OR to_card_id IN ${inIds}`, [...ids, ...ids]);
    // Layout nodes on sample cards go too; the owner's layouts themselves stay.
    await tx.execute(
      `DELETE FROM graph_layout_node WHERE is_sample = 1 OR card_id IN ${inIds}
          OR layout_id IN (SELECT id FROM graph_layout WHERE is_sample = 1)`, ids,
    );
    await tx.execute('DELETE FROM graph_layout WHERE is_sample = 1');
    // Images on sample cards (and their annotations); the owner's images lose a sample source.
    await tx.execute(
      `DELETE FROM annotation WHERE is_sample = 1
          OR card_media_id IN (SELECT id FROM card_media WHERE is_sample = 1 OR card_id IN ${inIds})`, ids,
    );
    await tx.execute(`DELETE FROM card_media WHERE is_sample = 1 OR card_id IN ${inIds}`, ids);
    await tx.execute('UPDATE card_media SET source_id = NULL WHERE source_id IN (SELECT id FROM source WHERE is_sample = 1)');
    await tx.execute('DELETE FROM source WHERE is_sample = 1');
    await tx.execute('DELETE FROM media WHERE is_sample = 1 AND id NOT IN (SELECT media_id FROM card_media)');
    for (const table of ['card_index', 'card_fts', 'card_ref', 'citation_index', 'card_tag', 'collection_card']) {
      await tx.execute(`DELETE FROM ${table} WHERE card_id IN ${inIds}`, ids);
    }
    await tx.execute(`DELETE FROM card WHERE id IN ${inIds}`, ids);
    for (const table of ['card_tag', 'collection_card', 'tag', 'collection', 'smart_collection']) {
      await tx.execute(`DELETE FROM ${table} WHERE is_sample = 1`);
    }
    for (const id of referrers) await writeCardIndex(tx, types, id);
    // Keep sample items still in use, including by deleted (restorable) fields, which the index leaves out.
    await tx.execute(
      `DELETE FROM choice_item WHERE is_sample = 1
         AND key NOT IN (SELECT key FROM card_index WHERE key IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM card WHERE instr(card.data, '"' || choice_item.key || '"') > 0)`,
    );
    return { deleted: ids.length };
  });
}
