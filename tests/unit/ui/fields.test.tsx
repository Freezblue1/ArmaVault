import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

async function openCard(typeKey: string, name: string) {
  const { repos } = await makeTestRepos();
  const card = await repos.cards.create({ typeKey, name });
  const app = await renderApp(`/card/${card.id}`, repos);
  await screen.findByTestId('card-name');
  return { ...app, card };
}

/** Clicks the field's edit control to enter edit mode and returns its text input. */
async function editField(user: Awaited<ReturnType<typeof openCard>>['user'], key: string) {
  const field = screen.getByTestId(`field-${key}`);
  await user.click(within(field).getByRole('button', { name: /^(edit|change)\b/i }));
  return within(field).queryByRole('textbox') ?? within(field).getByRole('combobox');
}

describe('number field', () => {
  it('accepts thousands separators', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    const input = await editField(user, 'number_built');
    await user.type(input, '1,347');
    await user.tab();
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.number_built).toEqual({ v: 1347 }));
    expect(screen.getByTestId('field-number_built')).toHaveTextContent('1,347');
  });

  it('reads a leading ~ as approximate', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'number_built'), '~1300');
    await user.tab();
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.number_built).toEqual({ v: 1300, approx: true }));
  });

  it('shows an error and saves nothing for garbage', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'number_built'), 'abc');
    await user.tab();
    expect(await screen.findByTestId('field-error-number_built')).toBeInTheDocument();
    expect((await repos.cards.get(card.id))!.data.number_built).toBeUndefined();
  });

  it('converts from the display unit to SI', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'combat_weight'), '57');
    await user.keyboard('{Enter}');
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.combat_weight).toEqual({ v: 57000 }));
    expect(screen.getByTestId('field-combat_weight')).toHaveTextContent('57 t');
  });

  it('reverts on Escape without saving', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'crew'), '5');
    await user.keyboard('{Escape}');
    expect((await repos.cards.get(card.id))!.data.crew).toBeUndefined();
    expect(within(screen.getByTestId('field-crew')).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('saves while typing after a short pause', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'crew'), '5');
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.crew).toEqual({ v: 5 }), { timeout: 2000 });
  });
});

describe('text field', () => {
  it('saves trimmed text', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'nickname'), '  Tiger ');
    await user.tab();
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.nickname).toEqual({ v: 'Tiger' }));
  });
});

describe('date field', () => {
  it('parses approximate years', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.type(await editField(user, 'design_start'), 'c. 1942');
    await user.tab();
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.design_start).toEqual({ v: { y: 1942, approx: true } }));
    expect(screen.getByTestId('field-design_start')).toHaveTextContent('c. 1942');
  });
});

describe('choice field', () => {
  it('quick-adds a new item and stores its key', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    const input = await editField(user, 'manufacturers');
    await user.type(input, 'Henschel');
    await user.click(await screen.findByRole('option', { name: /add “Henschel”/i }));
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.manufacturers).toEqual({ v: ['henschel'] }));
    expect((await repos.choices.items('manufacturers')).map((i) => i.label)).toEqual(['Henschel']);
  });

  it('picks an existing item', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    const input = await editField(user, 'role');
    await user.type(input, 'hea');
    await user.click(await screen.findByRole('option', { name: 'Heavy' }));
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.role).toEqual({ v: 'heavy' }));
    expect(screen.getByTestId('field-role')).toHaveTextContent('Heavy');
  });
});

describe('reference field', () => {
  it('creates and links a new card of the target type', async () => {
    const { user, repos, card } = await openCard('conflict', 'Battle of Kursk');
    const input = await editField(user, 'part_of');
    await user.type(input, 'Eastern Front');
    await user.click(await screen.findByRole('option', { name: /create conflict card “Eastern Front”/i }));
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.part_of).toBeDefined());
    const target = (await repos.cards.get(card.id))!.data.part_of!.v as string;
    expect((await repos.cards.get(target))!.name).toBe('Eastern Front');
    expect(within(screen.getByTestId('field-part_of')).getByRole('link', { name: 'Eastern Front' })).toHaveAttribute('href', `/card/${target}`);
  });
});

describe('computed field', () => {
  it('shows a dash until inputs exist', async () => {
    await openCard('tank', 'Tiger I');
    expect(screen.getByTestId('field-power_to_weight')).toHaveTextContent('—');
  });
});
