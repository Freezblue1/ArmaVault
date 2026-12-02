import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import type { Row } from '../../../src/core/domain/types';

async function openCard(typeKey: string, name: string) {
  const { repos } = await makeTestRepos();
  const card = await repos.cards.create({ typeKey, name });
  const app = await renderApp(`/card/${card.id}`, repos);
  await screen.findByTestId('card-name');
  return { ...app, card };
}

type User = Awaited<ReturnType<typeof openCard>>['user'];

async function fillCell(user: User, testId: string, text: string) {
  const cell = await screen.findByTestId(testId);
  await user.click(within(cell).getByRole('button', { name: /^(edit|change)\b/i }));
  const input = within(cell).queryByRole('textbox') ?? within(cell).getByRole('combobox');
  await user.type(input, `${text}{Enter}`);
}

describe('rows field', () => {
  it('computes effective armor per row', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.click(screen.getByTestId('add-row-armor'));
    await fillCell(user, 'cell-armor-0-thickness', '100');
    await fillCell(user, 'cell-armor-0-angle', '8');
    await user.click(screen.getByTestId('add-row-armor'));
    await fillCell(user, 'cell-armor-1-thickness', '80');
    await fillCell(user, 'cell-armor-1-angle', '9');
    expect(await screen.findByTestId('cell-armor-0-effective')).toHaveTextContent('100.98 mm');
    expect(screen.getByTestId('cell-armor-1-effective')).toHaveTextContent('81.00 mm');
    await waitFor(async () => expect(((await repos.cards.get(card.id))!.data.armor!.v as Row[])).toHaveLength(2));
  });

  it('removes a row and keeps the others’ ids', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I',
      data: { armor: { v: [{ _id: 'a', thickness: { v: 0.1 } }, { _id: 'b', thickness: { v: 0.08 } }] } },
    });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('remove-row-armor-0'));
    await waitFor(async () => expect(((await repos.cards.get(card.id))!.data.armor!.v as Row[]).map((r) => r._id)).toEqual(['b']));
  });

  it('moves a row up', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I',
      data: { armor: { v: [{ _id: 'a', thickness: { v: 0.1 } }, { _id: 'b', thickness: { v: 0.08 } }] } },
    });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('move-up-armor-1'));
    await waitFor(async () => expect(((await repos.cards.get(card.id))!.data.armor!.v as Row[]).map((r) => r._id)).toEqual(['b', 'a']));
  });

  it('edits nested rows', async () => {
    const { user, repos, card } = await openCard('gun', '8.8 cm KwK 36');
    await user.click(screen.getByTestId('add-row-ammunition'));
    await fillCell(user, 'cell-ammunition-0-name', 'PzGr. 39');
    await user.click(await screen.findByTestId('expand-ammunition-0-penetration'));
    await user.click(await screen.findByTestId('add-row-ammunition-0-penetration'));
    await fillCell(user, 'cell-ammunition-0-penetration-0-distance', '100');
    await fillCell(user, 'cell-ammunition-0-penetration-0-plate_angle', '30');
    await fillCell(user, 'cell-ammunition-0-penetration-0-penetration', '120');
    await waitFor(async () => {
      const ammo = (await repos.cards.get(card.id))!.data.ammunition!.v as Row[];
      const pen = (ammo[0]!.penetration as { v: Row[] }).v;
      expect(pen[0]!.distance).toEqual({ v: 100 });
      expect(pen[0]!.penetration).toEqual({ v: 0.12 });
    });
  });

  it('creates and links a gun from a main gun row', async () => {
    const { user, repos, card } = await openCard('tank', 'Tiger I');
    await user.click(screen.getByTestId('add-row-main_guns'));
    const cell = await screen.findByTestId('cell-main_guns-0-gun');
    await user.click(within(cell).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(cell).getByRole('combobox'), '8.8 cm KwK 36');
    await user.click(await screen.findByRole('option', { name: /create gun card “8.8 cm KwK 36”/i }));
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.main_guns).toBeDefined());
    const gunId = ((await repos.cards.get(card.id))!.data.main_guns!.v as Row[])[0]!.gun as { v: string };
    expect((await repos.cards.get(gunId.v))!.name).toBe('8.8 cm KwK 36');
    expect(await within(cell).findByRole('link', { name: '8.8 cm KwK 36' })).toBeInTheDocument();
  });
});
