import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { LibraryQuery } from '../core/search/query-types';
import type { Card, CardCategory, FieldValue } from '../core/domain/types';
import { DEFAULT_UNIT_PREFS, type UnitPrefs } from '../core/units/prefs';
import { useRepos } from './repo-context';
import { pendingSaves } from './pending-saves';

export const qk = {
  cardTypes: ['cardTypes'] as const,
  cardType: (key: string) => ['cardType', key] as const,
  cards: ['cards'] as const,
  cardList: (opts: object) => ['cards', 'list', opts] as const,
  card: (id: string) => ['cards', 'one', id] as const,
  refs: (id: string) => ['cards', 'refs', id] as const,
  choices: (listKey: string) => ['choices', listKey] as const,
};

export function useCardTypes() {
  const repos = useRepos();
  return useQuery({ queryKey: qk.cardTypes, queryFn: () => repos.cardTypes.list() });
}

export function useCardType(key: string | undefined) {
  const repos = useRepos();
  return useQuery({ queryKey: qk.cardType(key ?? ''), queryFn: () => repos.cardTypes.get(key!), enabled: Boolean(key) });
}

export function useCards(opts: { nameQuery?: string; category?: CardCategory; typeKeys?: string[]; limit?: number }) {
  const repos = useRepos();
  return useQuery({ queryKey: qk.cardList(opts), queryFn: () => repos.cards.list(opts) });
}

export function useCard(id: string) {
  const repos = useRepos();
  return useQuery({ queryKey: qk.card(id), queryFn: () => repos.cards.get(id) });
}

/** Name and deleted state of any card, including deleted ones (for showing references). */
export function useCardLabel(id: string) {
  const repos = useRepos();
  return useQuery({
    queryKey: ['cards', 'label', id],
    queryFn: async () => {
      const c = await repos.cards.get(id, { includeDeleted: true });
      return c ? { name: c.name, typeKey: c.typeKey, deleted: c.deletedAt !== null } : null;
    },
  });
}

export function useAllowsQuickAdd(listKey: string) {
  const repos = useRepos();
  return useQuery({ queryKey: ['choices', listKey, 'quickAdd'], queryFn: () => repos.choices.allowsQuickAdd(listKey) });
}

export function useChoices(listKey: string) {
  const repos = useRepos();
  return useQuery({ queryKey: qk.choices(listKey), queryFn: () => repos.choices.items(listKey) });
}

export function useRefs(id: string) {
  const repos = useRepos();
  return useQuery({
    queryKey: qk.refs(id),
    queryFn: async () => ({ outgoing: await repos.cards.outgoingRefs(id), incoming: await repos.cards.backlinks(id) }),
  });
}

/** Refreshes everything derived from cards after a write (lists, library, counts). */
export async function invalidateCards(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: qk.cards }),
    client.invalidateQueries({ queryKey: ['organize'] }),
    client.invalidateQueries({ queryKey: ['choices'] }),
  ]);
}

export function useLibrarySearch(query: LibraryQuery, valuePaths: string[], limit = 2000) {
  const repos = useRepos();
  return useQuery({
    queryKey: ['cards', 'library', query, valuePaths, limit],
    queryFn: () => repos.library.search(query, { limit, offset: 0 }, valuePaths),
    placeholderData: keepPreviousData,
  });
}

/** Labels of several choice lists at once: { listKey: { itemKey: label } }. */
export function useChoiceLabels(listKeys: string[]) {
  const repos = useRepos();
  return useQuery({
    queryKey: ['choices', 'labels', [...listKeys].sort()],
    queryFn: async () => {
      const out: Record<string, Record<string, string>> = {};
      for (const k of listKeys) out[k] = Object.fromEntries((await repos.choices.items(k)).map((i) => [i.key, i.label]));
      return out;
    },
  });
}

export function useIndexedPaths(typeKeys: string[]) {
  const repos = useRepos();
  return useQuery({ queryKey: ['types', 'paths', [...typeKeys].sort()], queryFn: () => repos.library.indexedPaths(typeKeys) });
}

export function useCollections() {
  const repos = useRepos();
  return useQuery({ queryKey: ['organize', 'collections'], queryFn: () => repos.collections.list() });
}

export function useSmartCollections() {
  const repos = useRepos();
  return useQuery({ queryKey: ['organize', 'smart'], queryFn: () => repos.smart.list() });
}

export function useComparisons() {
  const repos = useRepos();
  return useQuery({ queryKey: ['organize', 'comparisons'], queryFn: () => repos.comparisons.list() });
}

export function useTags() {
  const repos = useRepos();
  return useQuery({ queryKey: ['organize', 'tags'], queryFn: () => repos.tags.list() });
}

/** After a card type, section, field or choice list changes: everything that reads types or values. */
export async function invalidateTypes(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: qk.cardTypes }),
    client.invalidateQueries({ queryKey: ['cardType'] }),
    client.invalidateQueries({ queryKey: ['types'] }),
    client.invalidateQueries({ queryKey: ['choices'] }),
    client.invalidateQueries({ queryKey: qk.cards }),
    client.invalidateQueries({ queryKey: ['organize'] }),
  ]);
}

export function invalidateOrganize(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: ['organize'] });
}

export function useSetField(cardId: string) {
  const repos = useRepos();
  const client = useQueryClient();
  return useMutation<Card, Error, { key: string; value: FieldValue | undefined }>({
    mutationFn: ({ key, value }) => pendingSaves.track(repos.cards.setField(cardId, key, value)),
    onSuccess: (card) => {
      client.setQueryData(qk.card(cardId), card);
      void client.invalidateQueries({ queryKey: qk.refs(cardId) });
      void client.invalidateQueries({ queryKey: ['cards', 'refs'] });
      // Open comparisons show this card's values and winners.
      void client.invalidateQueries({ queryKey: ['cards', 'compare'] });
      // Text citations live inside rich-text values: usage counts and cited-by may change.
      void client.invalidateQueries({ queryKey: ['sources'] });
    },
  });
}

export const settingsKeys = { all: ['settings'] as const, units: ['settings', 'units'] as const, theme: ['settings', 'theme'] as const };

/** How values are shown and typed (metric/imperial plus overrides); metric until loaded. */
export function useUnitPrefs(): UnitPrefs {
  const repos = useRepos();
  return useQuery({ queryKey: settingsKeys.units, queryFn: () => repos.settings.unitPrefs() }).data ?? DEFAULT_UNIT_PREFS;
}

export function useSetUnitPrefs() {
  const repos = useRepos();
  const client = useQueryClient();
  return useMutation<void, Error, UnitPrefs>({
    mutationFn: (prefs) => repos.settings.setUnitPrefs(prefs),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: settingsKeys.all });
      await client.invalidateQueries({ queryKey: qk.cards });
    },
  });
}
