import { labelNeeds } from '../annotation/linked';
import { isRowsConfig, type Card, type CardType } from '../domain/types';
import type { FormatContext } from '../fields/format-value';
import { MAX_COMPARED } from '../repo/comparison-repo';
import type { Repositories } from '../repo';
import type { UnitPrefs } from '../units/prefs';
import type { CompareInput } from './build';

/** Card ids from `?cards=a,b`: trimmed, without empties or repeats, at most four. */
export function parseCompareIds(param: string | null): string[] {
  const ids = (param ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return [...new Set(ids)].slice(0, MAX_COMPARED);
}

/** Everything a comparison needs, loaded once; names and labels are looked up ahead of formatting. */
export type CompareData = {
  cards: Card[];
  types: Record<string, CardType>;
  related: Record<string, Card>;
  choiceLabels: Record<string, Record<string, string>>;
  cardNames: Record<string, string>;
};

/**
 * Loads the cards (deleted ones too; ids that no longer exist are skipped), their types, the
 * targets of followed references, and the choice labels and card names their values use.
 */
export async function loadCompareData(
  repos: Pick<Repositories, 'cards' | 'cardTypes' | 'choices'>, cardIds: string[],
): Promise<CompareData> {
  const types: Record<string, CardType> = {};
  const typeOf = async (key: string) => (types[key] ??= await repos.cardTypes.get(key));
  const cards: Card[] = [];
  for (const id of cardIds) {
    const card = await repos.cards.get(id, { includeDeleted: true });
    if (card) cards.push(card);
  }
  const related: Record<string, Card> = {};
  for (const card of cards) {
    const type = await typeOf(card.typeKey);
    for (const f of type.groups.flatMap((g) => g.fields)) {
      if (f.kind !== 'rows' || !isRowsConfig(f.config) || !f.config.compare || !('follow' in f.config.compare)) continue;
      const rows = card.data[f.key]?.v;
      const first = Array.isArray(rows) ? (rows[0] as Record<string, { v?: unknown } | undefined> | undefined) : undefined;
      const id = first?.[f.config.compare.follow]?.v;
      if (typeof id !== 'string' || related[id]) continue;
      const target = await repos.cards.get(id, { includeDeleted: true });
      if (target) {
        related[id] = target;
        await typeOf(target.typeKey);
      }
    }
  }
  const lists = new Set<string>();
  const refs = new Set<string>();
  for (const c of [...cards, ...Object.values(related)]) {
    const needs = labelNeeds(types[c.typeKey]!, c.data);
    needs.lists.forEach((l) => lists.add(l));
    needs.refs.forEach((r) => refs.add(r));
  }
  const choiceLabels: Record<string, Record<string, string>> = {};
  for (const list of lists) choiceLabels[list] = Object.fromEntries((await repos.choices.items(list)).map((i) => [i.key, i.label]));
  const cardNames: Record<string, string> = {};
  for (const id of refs) cardNames[id] = related[id]?.name ?? (await repos.cards.get(id, { includeDeleted: true }))?.name ?? '—';
  return { cards, types, related, choiceLabels, cardNames };
}

/** The builder's input for these preferences. */
export function compareInput(data: CompareData, units: UnitPrefs): CompareInput {
  const ctx: FormatContext = {
    units,
    choiceLabel: (list, key) => data.choiceLabels[list]?.[key] ?? key,
    cardName: (id) => data.cardNames[id] ?? '—',
  };
  return { cards: data.cards, types: data.types, related: data.related, ctx };
}
