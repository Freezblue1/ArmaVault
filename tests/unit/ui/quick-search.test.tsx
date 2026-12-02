import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { highlight } from '../../../src/ui/search/QuickSearch';
import { render } from '@testing-library/react';

async function seeded() {
  const { repos } = await makeTestRepos();
  const kursk = await repos.cards.create({ typeKey: 'conflict', name: 'Battle of Kursk' });
  const tiger = await repos.cards.create({
    typeKey: 'tank', name: 'Tiger I',
    data: { engagements: { v: [{ _id: 'e', conflict: { v: kursk.id }, outcome: { v: 'mixed' } }] } },
  });
  await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
  return { repos, kursk, tiger };
}

describe('quick search', () => {
  it('opens with Ctrl+K and focuses the search box', async () => {
    const { repos } = await seeded();
    const { user } = await renderApp('/', repos);
    await screen.findByTestId('nav-library');
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByTestId('quick-search-input')).toHaveFocus();
  });

  it('lists matches with the matched words highlighted', async () => {
    const { repos, tiger } = await seeded();
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('open-search'));
    await user.type(screen.getByTestId('quick-search-input'), 'kursk');
    const row = await screen.findByTestId(`quick-result-${tiger.id}`);
    expect(within(row).getByText('Tiger I')).toBeInTheDocument();
    expect(row.querySelector('mark')?.textContent).toBe('Kursk');
  });

  it('opens the chosen card with Enter', async () => {
    const { repos } = await seeded();
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('open-search'));
    await user.type(screen.getByTestId('quick-search-input'), 'panth');
    await screen.findByText('Panther', { selector: '.quick-name' });
    await user.keyboard('{Enter}');
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Panther');
    expect(screen.queryByTestId('quick-search')).not.toBeInTheDocument();
  });

  it('shows all results in the library as a words filter', async () => {
    const { repos, tiger } = await seeded();
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('open-search'));
    await user.type(screen.getByTestId('quick-search-input'), 'kursk');
    await user.click(await screen.findByTestId('quick-show-all'));
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('1 card'));
    expect(screen.getByTestId(`grid-card-${tiger.id}`)).toBeInTheDocument();
    expect(screen.getByTestId('filter-chip-0')).toHaveTextContent('Words: “kursk”');
  });

  it('closes with Escape', async () => {
    const { repos } = await seeded();
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('open-search'));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('quick-search')).not.toBeInTheDocument();
  });
});

describe('highlight', () => {
  it('turns markers into mark elements and keeps everything else as text', () => {
    const { container } = render(<p>{highlight('fought at [Kursk] with <img src=x onerror=alert(1)>')}</p>);
    expect(container.querySelector('mark')!.textContent).toBe('Kursk');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});
