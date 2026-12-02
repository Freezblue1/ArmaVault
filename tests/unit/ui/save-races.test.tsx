import { describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { pendingSaves } from '../../../src/ui/pending-saves';
import type { Repositories } from '../../../src/core/repo';
import type { Row } from '../../../src/core/domain/types';

/** Makes every save take `ms`, so a second action can start before the first one lands. */
function slowSaves(repos: Repositories, ms = 150) {
  const setField = repos.cards.setField.bind(repos.cards);
  repos.cards.setField = async (...args) => {
    await new Promise((r) => setTimeout(r, ms));
    return setField(...args);
  };
  const rename = repos.cards.rename.bind(repos.cards);
  repos.cards.rename = async (...args) => {
    await new Promise((r) => setTimeout(r, ms));
    return rename(...args);
  };
}

describe('save races', () => {
  it('keeps a cell edit when another row is removed before the edit lands', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I',
      data: { armor: { v: [{ _id: 'a', thickness: { v: 0.1 } }, { _id: 'b', thickness: { v: 0.08 } }, { _id: 'c', thickness: { v: 0.06 } }] } },
    });
    slowSaves(repos);
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const cell = await screen.findByTestId('cell-armor-0-notes');
    await user.click(within(cell).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(cell).getByRole('textbox'), 'Spaced{Enter}');
    await user.click(screen.getByTestId('remove-row-armor-2'));
    await waitFor(async () => {
      const rows = (await repos.cards.get(card.id))!.data.armor!.v as Row[];
      expect(rows.map((r) => r._id)).toEqual(['a', 'b']);
      expect(rows[0]!.notes).toEqual({ v: 'Spaced' });
    }, { timeout: 3000 });
  });

  it('keeps both of two quick picks in a multi-choice field', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    slowSaves(repos);
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const field = await screen.findByTestId('field-armor_types');
    await user.click(within(field).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(field).getByRole('combobox'), 'RHA');
    await user.click(await screen.findByRole('option', { name: 'RHA' }));
    await user.type(within(field).getByRole('combobox'), 'Cast');
    await user.click(await screen.findByRole('option', { name: 'Cast' }));
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.armor_types).toEqual({ v: ['rha', 'cast'] }), { timeout: 3000 });
  });

  it('reverts on Escape even while a typing save is in flight', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { nickname: { v: 'Tiger' } } });
    slowSaves(repos, 400);
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const field = await screen.findByTestId('field-nickname');
    await user.click(within(field).getByRole('button', { name: /^edit\b/i }));
    const input = within(field).getByRole('textbox');
    await user.clear(input);
    await user.type(input, 'Tigr');
    await act(() => new Promise((r) => setTimeout(r, 500))); // debounce fired, save still in flight
    await user.keyboard('{Escape}');
    await act(() => new Promise((r) => setTimeout(r, 1200)));
    expect((await repos.cards.get(card.id))!.data.nickname).toEqual({ v: 'Tiger' });
  });

  it('saves a card rename when the app flushes before closing', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('card-name'));
    const input = screen.getByTestId('card-name-input');
    await user.clear(input);
    await user.type(input, 'Tiger I');
    await act(() => pendingSaves.flush());
    expect((await repos.cards.get(card.id))!.name).toBe('Tiger I');
  });

  it('saves pending typing when the card view goes away without a blur', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user, unmount } = await renderApp(`/card/${card.id}`, repos);
    const field = await screen.findByTestId('field-nickname');
    await user.click(within(field).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(field).getByRole('textbox'), 'Tiger');
    unmount();
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.nickname).toEqual({ v: 'Tiger' }));
  });

  it('adds a list entry typed without Enter when the app flushes', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const field = await screen.findByTestId('field-strengths');
    await user.click(within(field).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(field).getByRole('textbox'), 'Thick armor');
    await act(() => pendingSaves.flush());
    expect((await repos.cards.get(card.id))!.data.strengths).toEqual({ v: ['Thick armor'] });
  });

  it('links an existing card instead of creating a duplicate when Enter is pressed quickly', async () => {
    const { repos } = await makeTestRepos();
    const mg = await repos.cards.create({ typeKey: 'gun', name: 'MG 34' });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const list = repos.cards.list.bind(repos.cards);
    repos.cards.list = async (...args) => {
      await new Promise((r) => setTimeout(r, 100));
      return list(...args);
    };
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('add-row-main_guns'));
    const cell = await screen.findByTestId('cell-main_guns-0-gun');
    await user.click(within(cell).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(cell).getByRole('combobox'), 'MG 34{Enter}');
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.main_guns).toBeDefined(), { timeout: 3000 });
    const row = ((await repos.cards.get(card.id))!.data.main_guns!.v as Row[])[0]!;
    expect(row.gun).toEqual({ v: mg.id });
    expect((await list({ typeKeys: ['gun'] })).map((c) => c.name)).toEqual(['MG 34']);
  });
});
