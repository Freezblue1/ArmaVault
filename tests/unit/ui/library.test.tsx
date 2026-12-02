import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';

async function seed(repos: Repositories) {
  const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36', data: { caliber: { v: 0.088 } } });
  const tiger = await repos.cards.create({
    typeKey: 'tank', name: 'Tiger I', data: {
      nations: { v: ['de_1933'] }, role: { v: 'heavy' }, service_entry: { v: { y: 1942, m: 8 } }, retirement: { v: { y: 1945 } },
      main_guns: { v: [{ _id: 'm', gun: { v: gun.id } }] }, combat_weight: { v: 57000 },
      armor: { v: [{ _id: 'a', zone: { v: 'hull_upper_front' }, thickness: { v: 0.1 }, angle: { v: 8 } }] },
    },
  });
  const panther = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { service_entry: { v: { y: 1943 } }, role: { v: 'medium' } } });
  const proto = await repos.cards.create({ typeKey: 'tank', name: 'Undated' });
  const bf = await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109 G-6', data: { max_speed: { v: 630 / 3.6 }, ceiling: { v: 12000 } } });
  return { gun, tiger, panther, proto, bf };
}

describe('grid view', () => {
  it('shows role, nation, years and key specs on each tile', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, bf } = await seed(repos);
    await renderApp('/', repos);
    const tile = await screen.findByTestId(`grid-card-${tiger.id}`);
    await waitFor(() => expect(tile).toHaveTextContent('Heavy'));
    expect(tile).toHaveTextContent('Germany (1933–45)');
    expect(tile).toHaveTextContent('1942–1945');
    expect(tile).toHaveTextContent('88 mm');
    expect(tile).toHaveTextContent('101 mm');
    expect(tile).toHaveTextContent('57 t');
    const air = screen.getByTestId(`grid-card-${bf.id}`);
    expect(air).toHaveTextContent('630 km/h');
    expect(air).toHaveTextContent('12,000 m');
  });

  it('marks sample cards', async () => {
    const { repos } = await makeTestRepos();
    const s = await repos.cards.create({ typeKey: 'tank', name: 'Sample tank', isSample: true });
    await renderApp('/', repos);
    expect(await screen.findByTestId(`grid-card-${s.id}`)).toHaveTextContent('Sample');
  });
});

describe('table view', () => {
  it('switches to a table with default columns', async () => {
    const { repos } = await makeTestRepos();
    const { tiger } = await seed(repos);
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('view-table'));
    const table = await screen.findByTestId('library-table');
    expect(within(table).getByRole('columnheader', { name: /service entry/i })).toBeInTheDocument();
    const row = await within(table).findByTestId(`row-${tiger.id}`);
    expect(row).toHaveTextContent('Aug 1942');
    expect(row).toHaveTextContent('Heavy');
  });

  it('sorts by a column, toggles direction and keeps empty values last', async () => {
    const { repos } = await makeTestRepos();
    await seed(repos);
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('view-table'));
    const names = () => within(screen.getByTestId('library-table')).getAllByTestId(/^row-/).map((r) => r.querySelector('.cell-name')!.textContent);
    await user.click(await screen.findByTestId('sort-service_entry'));
    await waitFor(() => expect(names()).toEqual(['Tiger I', 'Panther', 'Bf 109 G-6', 'Undated']));
    await user.click(screen.getByTestId('sort-service_entry'));
    await waitFor(() => expect(names().slice(0, 2)).toEqual(['Panther', 'Tiger I']));
    expect(names().at(-1)).toBe('Undated');
  });

  it('adds a column from the picker', async () => {
    const { repos } = await makeTestRepos();
    const { tiger } = await seed(repos);
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('view-table'));
    await user.click(await screen.findByTestId('column-picker'));
    await user.click(await screen.findByRole('checkbox', { name: 'Combat weight' }));
    expect(await within(await screen.findByTestId(`row-${tiger.id}`)).findByText('57 t')).toBeInTheDocument();
  });

  it('counts selected rows', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, panther } = await seed(repos);
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('view-table'));
    await user.click(await screen.findByTestId(`select-${tiger.id}`));
    await user.click(screen.getByTestId(`select-${panther.id}`));
    expect(screen.getByTestId('selection-count')).toHaveTextContent('2 selected');
  });
});
