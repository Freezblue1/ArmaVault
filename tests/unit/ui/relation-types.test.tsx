import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

describe('relation types in settings', () => {
  it('lists built-in types', async () => {
    await renderApp('/settings');
    expect(await screen.findByTestId('relation-type-row-successor_of')).toHaveTextContent(/Successor of.*Predecessor of/);
    expect(screen.getByTestId('relation-type-row-successor_of')).toHaveTextContent(/built-in/i);
  });

  it('adds a custom type that can then be used on a card', async () => {
    const { repos } = await makeTestRepos();
    const tank = await repos.cards.create({ typeKey: 'tank', name: 'Panzer 38(t)' });
    const { user } = await renderApp('/settings', repos);
    await user.type(await screen.findByTestId('new-relation-label'), 'Licence-built as');
    await user.type(screen.getByTestId('new-relation-inverse'), 'Licence-built from');
    await user.click(screen.getByTestId('new-relation-save'));
    const t = await waitFor(async () => {
      const found = (await repos.relations.types()).find((x) => x.label === 'Licence-built as');
      expect(found).toBeDefined();
      return found!;
    });
    expect(await screen.findByTestId(`relation-type-row-${t.key}`)).toHaveTextContent('Licence-built from');
    await user.click(screen.getByTestId('nav-library'));
    await user.click(await screen.findByTestId(`grid-card-${tank.id}`));
    await user.click(await screen.findByTestId('add-relation'));
    expect(screen.getByRole('option', { name: 'Licence-built as' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Licence-built from' })).toBeInTheDocument();
  });

  it('asks before deleting a custom type that is in use', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    const t = await repos.relations.createType({ label: 'Rebuilt as', inverseLabel: 'Rebuilt from', symmetric: false });
    await repos.relations.add({ typeKey: t.key, fromId: a.id, toId: b.id });
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId(`delete-relation-type-${t.key}`));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('1 relation');
    await user.click(within(dialog).getByTestId('confirm-delete-relation-type'));
    await waitFor(async () => expect((await repos.relations.types()).some((x) => x.key === t.key)).toBe(false));
    expect(await repos.relations.forCard(a.id)).toEqual([]);
  });

  it('needs reverse wording unless it reads the same both ways', async () => {
    const { user } = await renderApp('/settings');
    await user.type(await screen.findByTestId('new-relation-label'), 'Trialled with');
    expect(screen.getByTestId('new-relation-save')).toBeDisabled();
    await user.click(screen.getByTestId('new-relation-symmetric'));
    expect(screen.getByTestId('new-relation-inverse')).toBeDisabled();
    expect(screen.getByTestId('new-relation-save')).toBeEnabled();
  });
});
