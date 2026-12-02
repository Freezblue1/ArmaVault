import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { loadSamples } from '../../../src/core/sample/sample-loader';

type User = Awaited<ReturnType<typeof renderApp>>['user'];

async function addFilter(user: User, id: string) {
  await user.click(screen.getByTestId('add-filter'));
  await user.click(await screen.findByTestId(`add-filter-${id}`));
  return screen.findByTestId('filter-editor');
}

async function check(user: User, editor: HTMLElement, label: string) {
  await user.click(within(editor).getByRole('checkbox', { name: label }));
}

describe('filter bar', () => {
  it('builds the done query through the filters', async () => {
    const { repos, db } = await makeTestRepos();
    await loadSamples(repos, db);
    const { user } = await renderApp('/', repos);
    await screen.findByText('Panther Ausf. A');

    let ed = await addFilter(user, 'type');
    await check(user, ed, 'Tank');
    await user.click(within(ed).getByTestId('filter-apply'));

    ed = await addFilter(user, 'nation');
    await check(user, ed, 'Germany (1933–45)');
    await user.click(within(ed).getByTestId('filter-apply'));

    ed = await addFilter(user, 'role');
    await check(user, ed, 'Medium');
    await user.click(within(ed).getByTestId('filter-apply'));

    ed = await addFilter(user, 'inService');
    await user.clear(within(ed).getByTestId('in-service-from'));
    await user.type(within(ed).getByTestId('in-service-from'), '1942');
    await user.clear(within(ed).getByTestId('in-service-to'));
    await user.type(within(ed).getByTestId('in-service-to'), '1944');
    await user.click(within(ed).getByTestId('filter-apply'));

    ed = await addFilter(user, 'caliber');
    await user.type(within(ed).getByTestId('range-min'), '75');
    await user.click(within(ed).getByTestId('filter-apply'));

    await user.selectOptions(screen.getByTestId('sort-select'), 'service_entry');

    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('2 cards'));
    const tiles = screen.getAllByTestId(/^grid-card-/).map((t) => t.querySelector('.tile-name')!.textContent);
    expect(tiles).toEqual(['Panzer IV Ausf. H', 'Panther Ausf. A']);
    const chips = screen.getAllByTestId(/^filter-chip-/).map((c) => c.textContent);
    expect(chips.join(' | ')).toMatch(/Type: Tank.*Nation: Germany \(1933–45\).*Role: Medium.*In service 1942–1944.*Main gun caliber ≥ 75 mm/);
  });

  it('removes a filter with its chip', async () => {
    const { repos, db } = await makeTestRepos();
    await loadSamples(repos, db);
    const { user } = await renderApp('/', repos);
    await screen.findByText('Panther Ausf. A');
    const ed = await addFilter(user, 'nation');
    await check(user, ed, 'United Kingdom');
    await user.click(within(ed).getByTestId('filter-apply'));
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('3 cards'));
    await user.click(screen.getByTestId('remove-filter-0'));
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('20 cards'));
  });

  it('defaults the armor filter to the hull upper front, effective thickness', async () => {
    const { repos, db } = await makeTestRepos();
    await loadSamples(repos, db);
    const { user } = await renderApp('/', repos);
    await screen.findByText('Panther Ausf. A');
    const ed = await addFilter(user, 'armor');
    expect(within(ed).getByTestId<HTMLSelectElement>('armor-zone').value).toBe('hull_upper_front');
    expect(within(ed).getByRole('radio', { name: /effective/i })).toBeChecked();
    await user.type(within(ed).getByTestId('range-min'), '130');
    await user.click(within(ed).getByTestId('filter-apply'));
    // Panther ≈ 139 mm, Tiger II ≈ 233 mm, IS-2 = 240 mm, Centurion ≈ 140 mm, M26 (102 mm @ 46°) ≈ 147 mm.
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('5 cards'));
    expect(screen.getByTestId(/^filter-chip-/)).toHaveTextContent('Hull upper front');
  });

  it('filters by conflict including its battles', async () => {
    const { repos, db } = await makeTestRepos();
    await loadSamples(repos, db);
    const { user } = await renderApp('/', repos);
    await screen.findByText('Panther Ausf. A');
    const ed = await addFilter(user, 'conflict');
    await user.type(within(ed).getByTestId('card-search'), 'Eastern');
    await user.click(await within(ed).findByRole('checkbox', { name: 'Eastern Front' }));
    await user.click(within(ed).getByTestId('filter-apply'));
    // Kursk engagements: Panzer IV H, StuG III G, T-34 (1941), Il-2M, Ju 87 D
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('5 cards'));
  });

  it('adds a condition on any field', async () => {
    const { repos, db } = await makeTestRepos();
    await loadSamples(repos, db);
    const { user } = await renderApp('/', repos);
    await screen.findByText('Panther Ausf. A');
    const ed = await addFilter(user, 'custom');
    await user.selectOptions(within(ed).getByTestId('custom-path'), 'number_built');
    await user.type(within(ed).getByTestId('range-min'), '10000');
    await user.click(within(ed).getByTestId('filter-apply'));
    // T-34 (35,000), T-34-85 (55,000), Il-2M (36,183), MiG-15bis (13,130)
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('4 cards'));
    expect(screen.getByTestId(/^filter-chip-/)).toHaveTextContent('Number built ≥ 10,000');
  });
});
