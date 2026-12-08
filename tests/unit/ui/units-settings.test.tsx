import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { loadSamples } from '../../../src/core/sample/sample-loader';
import type { Row } from '../../../src/core/domain/types';

async function tankWithArmor() {
  const t = await makeTestRepos();
  const card = await t.repos.cards.create({
    typeKey: 'tank', name: 'Panther',
    data: {
      armor: { v: [{ _id: 'r1', zone: { v: 'hull_upper_front' }, thickness: { v: 0.1 }, angle: { v: 0 } }] },
      speed_road: { v: 40 / 3.6 },
    },
  });
  return { ...t, card };
}

describe('units settings', () => {
  it('stores the unit system and overrides chosen in Settings', async () => {
    const { repos } = await makeTestRepos();
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('units-system-imperial'));
    await waitFor(async () => expect((await repos.settings.unitPrefs()).system).toBe('imperial'));
    await user.selectOptions(screen.getByTestId('units-override-power'), 'kW');
    await waitFor(async () => expect(await repos.settings.unitPrefs()).toEqual({ system: 'imperial', overrides: { power: 'kW' } }));
    await user.selectOptions(screen.getByTestId('units-override-power'), '');
    await waitFor(async () => expect(await repos.settings.unitPrefs()).toEqual({ system: 'imperial', overrides: {} }));
    expect(within(screen.getByTestId('units-override-speed')).getByRole('option', { name: 'Follow metric/imperial' })).toBeInTheDocument();
  });

  it('shows the card in imperial and stores typed inches as SI', async () => {
    const { repos, card } = await tankWithArmor();
    await repos.settings.setUnitPrefs({ system: 'imperial', overrides: {} });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const cell = await screen.findByTestId('cell-armor-0-thickness');
    await waitFor(() => expect(cell).toHaveTextContent('3.937008 in'));
    expect(screen.getByTestId('field-speed_road')).toHaveTextContent('24.854848 mph');

    await user.click(within(cell).getByRole('button', { name: /^(edit|change)\b/i }));
    const input = within(cell).getByRole('textbox');
    await user.clear(input);
    await user.type(input, '4{Enter}');
    await waitFor(async () => {
      const rows = (await repos.cards.get(card.id))!.data.armor!.v as Row[];
      expect((rows[0]!.thickness as { v: number }).v).toBeCloseTo(0.1016, 10);
    });
  });

  it('applies a speed override to vehicle speeds but not to muzzle velocity', async () => {
    const { repos, card } = await tankWithArmor();
    const gun = await repos.cards.create({
      typeKey: 'gun', name: '7.5 cm KwK 42',
      data: { ammunition: { v: [{ _id: 'a1', name: { v: 'PzGr 39/42' }, muzzle_velocity: { v: 925 } }] } },
    });
    await repos.settings.setUnitPrefs({ system: 'metric', overrides: { speed: 'kn' } });
    const first = await renderApp(`/card/${card.id}`, repos);
    await waitFor(() => expect(screen.getByTestId('field-speed_road')).toHaveTextContent('21.598272 kn'));
    first.unmount();
    await renderApp(`/card/${gun.id}`, repos);
    expect(await screen.findByTestId('cell-ammunition-0-muzzle_velocity')).toHaveTextContent('925 m/s');
  });

  it('shows and reads filter values in the displayed unit', async () => {
    const { repos, db } = await makeTestRepos();
    await loadSamples(repos, db);
    await repos.settings.setUnitPrefs({ system: 'imperial', overrides: {} });
    const { user } = await renderApp('/', repos);
    await screen.findByText('Panther Ausf. A');
    await user.click(screen.getByTestId('add-filter'));
    await user.click(await screen.findByTestId('add-filter-caliber'));
    const ed = await screen.findByTestId('filter-editor');
    expect(within(ed).getByText('in')).toBeInTheDocument();
    await user.type(within(ed).getByTestId('range-min'), '3');
    await user.click(within(ed).getByTestId('filter-apply'));
    const chip = (await screen.findAllByTestId(/^filter-chip-/)).map((c) => c.textContent).join(' | ');
    expect(chip).toMatch(/Main gun caliber ≥ 3 in/);
  });
});
