import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { labelNeeds, resolveShapes, type LabelContext, type ResolvedLabel } from '../../core/annotation/linked';
import type { AnnotationShape } from '../../core/annotation/shapes';
import type { Card, CardType } from '../../core/domain/types';
import { useCard, useCardType, useUnitSystem } from '../queries';
import { useRepos } from '../repo-context';

/** The card, its type and what linked labels need to name its values (choice labels, referenced cards). */
export function useLabelSource(cardId: string): { card: Card; type: CardType; ctx: LabelContext } | undefined {
  const repos = useRepos();
  const unitSystem = useUnitSystem();
  const card = useCard(cardId).data ?? undefined;
  const type = useCardType(card?.typeKey).data;
  const needs = useMemo(() => (card && type ? labelNeeds(type, card.data) : null), [card, type]);
  const names = useQuery({
    queryKey: ['cards', 'label-names', needs],
    enabled: needs !== null,
    queryFn: async () => {
      const choices = new Map<string, string>();
      for (const list of needs!.lists) for (const item of await repos.choices.items(list)) choices.set(`${list}\u0000${item.key}`, item.label);
      const cards = new Map<string, string>();
      for (const id of needs!.refs) cards.set(id, (await repos.cards.get(id, { includeDeleted: true }))?.name ?? '—');
      return { choices, cards };
    },
  }).data;
  return useMemo(() => {
    if (!card || !type || !names) return undefined;
    const ctx: LabelContext = {
      unitSystem,
      choiceLabel: (list, key) => names.choices.get(`${list}\u0000${key}`) ?? key,
      cardName: (id) => names.cards.get(id) ?? '—',
    };
    return { card, type, ctx };
  }, [card, type, names, unitSystem]);
}

/** Linked labels of a drawing as they read on the card now (empty until the card has loaded). */
export function useResolved(cardId: string, shapes: AnnotationShape[]): Map<string, ResolvedLabel> {
  const src = useLabelSource(cardId);
  return useMemo(() => (src ? resolveShapes(src.type, src.card.data, shapes, src.ctx) : new Map<string, ResolvedLabel>()), [src, shapes]);
}
