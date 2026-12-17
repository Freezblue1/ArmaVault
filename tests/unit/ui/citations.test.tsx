import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import type { Row } from '../../../src/core/domain/types';

type User = Awaited<ReturnType<typeof renderApp>>['user'];

function editorIn(testId: string): Editor {
  const dom: HTMLElement & { editor?: Editor } = within(screen.getByTestId(testId)).getByRole('textbox');
  if (!dom.editor) throw new Error('no TipTap editor on element');
  return dom.editor;
}

async function tank() {
  const { repos } = await makeTestRepos();
  const card = await repos.cards.create({
    typeKey: 'tank', name: 'Panther',
    data: { armor: { v: [{ _id: 'r1', thickness: { v: 0.08 }, angle: { v: 55 } }] }, combat_weight: { v: 44800 } },
  });
  return { repos, card };
}

async function citeNewBook(user: User, opener: string, page: string) {
  await user.click(await screen.findByTestId(opener));
  const pop = await screen.findByTestId('cite-popover');
  await user.click(within(pop).getByTestId('source-new'));
  await user.type(within(pop).getByTestId('source-new-title'), 'Panzer Tracts 5-4');
  await user.type(within(pop).getByTestId('source-new-author'), 'Jentz');
  await user.type(within(pop).getByTestId('cite-page'), page);
  await user.click(within(pop).getByTestId('cite-save'));
  await waitFor(() => expect(screen.queryByTestId('cite-popover')).toBeNull());
}

describe('citations', () => {
  it('cites a table cell to a new book; the marker survives an edit; a second citation is numbered 2', async () => {
    const { repos, card } = await tank();
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await citeNewBook(user, 'cite-armor-0-thickness', '12');

    const marker = await within(screen.getByTestId('cell-armor-0-thickness')).findByTestId('cite-marker');
    expect(marker).toHaveTextContent('1');
    await waitFor(() => expect(marker).toHaveAttribute('title', 'Jentz, Panzer Tracts 5-4, p. 12'));
    const [source] = await repos.sources.list();
    expect(((await repos.cards.get(card.id))!.data.armor!.v as Row[])[0]!.thickness).toMatchObject({ cites: [{ sourceId: source!.id, page: '12' }] });

    // Edit the thickness: the citation stays.
    const cell = screen.getByTestId('cell-armor-0-thickness');
    await user.click(within(cell).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(cell).getByRole('textbox'), '{Control>}a{/Control}85{Enter}');
    await waitFor(async () => expect(((await repos.cards.get(card.id))!.data.armor!.v as Row[])[0]!.thickness).toMatchObject({ v: 0.085, cites: [{ page: '12' }] }));
    expect(within(screen.getByTestId('cell-armor-0-thickness')).getByTestId('cite-marker')).toHaveTextContent('1');

    // Cite the combat weight with the existing source: Basic specs come before Armor, so it takes 1.
    await user.click(screen.getByTestId('cite-combat_weight'));
    const pop = await screen.findByTestId('cite-popover');
    await user.click(await within(pop).findByTestId(`source-option-${source!.id}`));
    await user.click(within(pop).getByTestId('cite-save'));
    expect(await within(screen.getByTestId('field-combat_weight')).findByTestId('cite-marker')).toHaveTextContent('1');
    expect(within(screen.getByTestId('cell-armor-0-thickness')).getByTestId('cite-marker')).toHaveTextContent('2');

    // Remove it again from the popover.
    await user.click(screen.getByTestId('cite-combat_weight'));
    await user.click(await within(await screen.findByTestId('cite-popover')).findByTestId('cite-remove-0'));
    await waitFor(() => expect(within(screen.getByTestId('field-combat_weight')).queryByTestId('cite-marker')).toBeNull());
    expect((await repos.cards.get(card.id))!.data.combat_weight).toEqual({ v: 44800 });
  });

  it('offers no Cite on calculated values', async () => {
    const { repos, card } = await tank();
    await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('cite-armor-0-thickness');
    expect(screen.queryByTestId('cite-armor-0-effective')).toBeNull();
    expect(screen.queryByTestId('cite-power_to_weight')).toBeNull();
    expect(screen.getByTestId('cite-combat_weight')).toBeInTheDocument();
  });

  it('cites selected text in History; the source page lists it as "in History"', async () => {
    const { repos, card } = await tank();
    const s = await repos.sources.create({ kind: 'book', title: 'Germany’s Panther Tank', author: 'Jentz' });
    await repos.cards.setField(card.id, 'history', { v: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'MAN won the contract.' }] }] } });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await screen.findByText('MAN won the contract.');
    editorIn('field-history').commands.setTextSelection({ from: 1, to: 4 });
    await user.click(within(screen.getByTestId('field-history')).getByTestId('rich-cite'));
    const pop = await screen.findByTestId('cite-popover');
    await user.click(await within(pop).findByTestId(`source-option-${s.id}`));
    await user.type(within(pop).getByTestId('cite-page'), '41');
    await user.click(within(pop).getByTestId('cite-save'));

    expect(await within(screen.getByTestId('field-history')).findByTestId('cite-marker')).toHaveTextContent('1');
    await waitFor(async () => expect(await repos.sources.citedBy(s.id)).toEqual([expect.objectContaining({ location: 'text', label: 'Identity and history notes' })]), { timeout: 3000 });

    await user.click(within(screen.getByTestId('field-history')).getByTestId('cite-marker'));
    expect(await screen.findByTestId('source-cited-by')).toHaveTextContent('in Identity and history notes');
  });
});
