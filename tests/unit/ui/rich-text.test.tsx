import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

const doc = (...content: object[]) => ({ type: 'doc', content });
const para = (...content: object[]) => ({ type: 'paragraph', content });

function editorIn(testId: string): Editor {
  const dom: HTMLElement & { editor?: Editor } = within(screen.getByTestId(testId)).getByRole('textbox');
  if (!dom.editor) throw new Error('no TipTap editor on element');
  return dom.editor;
}

describe('rich text field', () => {
  it('shows stored text', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I', data: { history: { v: doc(para({ type: 'text', text: 'Heavy tank of the Wehrmacht.' })) } },
    });
    await renderApp(`/card/${card.id}`, repos);
    expect(await screen.findByText('Heavy tank of the Wehrmacht.')).toBeInTheDocument();
  });

  it('saves edits as a document', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('field-history');
    editorIn('field-history').commands.insertContent('Heavy');
    await waitFor(async () => expect(JSON.stringify((await repos.cards.get(card.id))!.data.history)).toContain('Heavy'), { timeout: 3000 });
  });

  it('clears the value when the text is emptied', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I', data: { history: { v: doc(para({ type: 'text', text: 'Draft' })) } },
    });
    await renderApp(`/card/${card.id}`, repos);
    await screen.findByText('Draft');
    editorIn('field-history').commands.clearContent(true);
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.history).toBeUndefined(), { timeout: 3000 });
  });

  it('renders a card mention as a link with the card’s current name', async () => {
    const { repos } = await makeTestRepos();
    const bf = await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109 G-6' });
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I',
      data: { history: { v: doc(para({ type: 'text', text: 'Escorted by ' }, { type: 'mention', attrs: { id: bf.id, label: 'old name' } })) } },
    });
    await renderApp(`/card/${card.id}`, repos);
    const link = await within(await screen.findByTestId('field-history')).findByRole('link', { name: 'Bf 109 G-6' });
    expect(link).toHaveAttribute('href', `/card/${bf.id}`);
  });

  it('shows the guide text while a notes box is empty', async () => {
    const { repos, db } = await makeTestRepos();
    await db.execute('UPDATE field_def SET config = ? WHERE key = ?', [JSON.stringify({ placeholder: '• Engine\n• Transmission' }), 'history']);
    repos.cardTypes.invalidate();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await renderApp(`/card/${card.id}`, repos);
    const field = await screen.findByTestId('field-history');
    await waitFor(() => expect(field.querySelector('[data-placeholder]')).toHaveAttribute('data-placeholder', '• Engine\n• Transmission'));
    editorIn('field-history').commands.insertContent('Maybach');
    await waitFor(() => expect(field.querySelector('.is-empty[data-placeholder]')).toBeNull());
    await waitFor(async () => expect(JSON.stringify((await repos.cards.get(card.id))!.data.history)).toContain('Maybach'), { timeout: 3000 });
    expect(JSON.stringify((await repos.cards.get(card.id))!.data.history)).not.toContain('Engine');
  });

  it('shows no guide text when the field has none', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109 G-6' });
    await renderApp(`/card/${card.id}`, repos);
    const field = await screen.findByTestId('field-history');
    await screen.findAllByRole('textbox');
    expect(field.querySelector('[data-placeholder]:not([data-placeholder=""])')).toBeNull();
  });
});
