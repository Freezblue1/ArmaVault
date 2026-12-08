import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { LibraryQuery } from '../../../src/core/search/query-types';

describe('library with owner-made types', () => {
  let repos: Repositories;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
  });

  it('a condition on a deleted field matches nothing until restored', async () => {
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    const field = await repos.typeEdit.addField(hull.key, { label: 'Hull number', kind: 'number', config: { quantity: 'count', unit: { metric: 'count', imperial: 'count' }, precision: 0 } });
    expect(field.key).toBe('c_hull_number');
    await repos.cards.create({ typeKey: 'ship', name: 'Bismarck', data: { c_hull_number: { v: 5 } } });
    const q: LibraryQuery = { conditions: [{ kind: 'number', paths: ['c_hull_number'], min: 1 }], sort: { path: 'c_hull_number', dir: 'asc' } };

    expect((await repos.library.search(q)).total).toBe(1);
    await repos.typeEdit.deleteField(field.id);
    expect((await repos.library.search(q)).total).toBe(0);
    expect((await repos.library.search({ conditions: [], sort: { path: 'c_hull_number', dir: 'asc' } })).total).toBeGreaterThan(0);
    await repos.typeEdit.restoreField(field.id);
    expect((await repos.library.search(q)).total).toBe(1);
  });
});
