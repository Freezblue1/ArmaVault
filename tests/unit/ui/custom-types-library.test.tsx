import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { visibleTypes } from '../../../src/ui/library/LibraryView';
import { DEFAULT_TILE_FIELDS, tilePaths } from '../../../src/core/library/tiles';

describe('owner-made types in the library', () => {
  it('shows a new vehicle type in the library by default with its tile figures', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    await repos.typeEdit.createType({ name: 'Document', namePlural: 'Documents', icon: 'document', category: 'reference' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    await repos.typeEdit.addField(hull.key, { label: 'Displacement', kind: 'number', config: { quantity: 'mass', unit: { metric: 't', imperial: 't' }, precision: 0 } });
    await repos.typeEdit.updateType('ship', { tileFields: ['c_displacement'] });
    const ship = await repos.cards.create({ typeKey: 'ship', name: 'Bismarck', data: { c_displacement: { v: 41700000 } } });
    const doc = await repos.cards.create({ typeKey: 'document', name: 'Field manual' });

    await renderApp('/', repos);
    const tile = await screen.findByTestId(`grid-card-${ship.id}`);
    await waitFor(() => expect(tile).toHaveTextContent('Displacement'));
    expect(tile).toHaveTextContent('41,700 t');
    expect(screen.queryByTestId(`grid-card-${doc.id}`)).toBeNull();
  });

  it('defaults to every vehicle type for filters and columns', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const types = await repos.cardTypes.list();
    expect(visibleTypes([], types)).toEqual(types.filter((t) => t.category === 'vehicle').map((t) => t.key));
    expect(visibleTypes([], types)).toContain('ship');
    expect(visibleTypes([{ kind: 'type', anyOf: ['gun'] }], types)).toEqual(['gun']);
    expect(tilePaths(types.find((t) => t.key === 'tank')!)).toEqual(DEFAULT_TILE_FIELDS.tank);
  });
});
