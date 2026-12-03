import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

describe('settings', () => {
  it('loads the sample vehicles', async () => {
    const { user } = await renderApp('/settings');
    await user.click(await screen.findByTestId('load-samples'));
    expect(await screen.findByText(/added 20 sample vehicles/i)).toBeInTheDocument();
    await user.click(screen.getByTestId('nav-library'));
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('20 cards'));
  });

  it('offers loading only while no samples exist', async () => {
    const { repos } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    await renderApp('/settings', repos);
    expect(await screen.findByTestId('load-samples')).toBeDisabled();
    expect(await screen.findByText(/sample cards are loaded/i)).toBeInTheDocument();
    expect(screen.getByTestId('load-samples')).toBeDisabled();
  });

  it('deletes samples after confirmation and keeps the owner’s cards', async () => {
    const { repos } = await makeTestRepos();
    await repos.cards.create({ typeKey: 'tank', name: 'My Tiger' });
    await repos.maintenance.loadSamples();
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('delete-samples'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/cards/i);
    expect(dialog).toHaveTextContent(/cannot be undone/i);
    expect(dialog).toHaveTextContent('Relations you added to sample cards are removed too.');
    await user.click(within(dialog).getByTestId('confirm-delete-samples'));
    expect(await screen.findByText(/deleted \d+ sample cards/i)).toBeInTheDocument();
    expect((await repos.cards.list()).map((c) => c.name)).toEqual(['My Tiger']);
    expect(screen.getByTestId('delete-samples')).toBeDisabled();
  });

  it('cancels deleting samples', async () => {
    const { repos } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('delete-samples'));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    expect(await repos.maintenance.countSamples()).toBeGreaterThan(0);
  });

  it('rebuilds the search index and reports the count', async () => {
    const { repos } = await makeTestRepos();
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('rebuild-index'));
    expect(await screen.findByText('Rebuilt the search index for 2 cards.')).toBeInTheDocument();
  });
});
