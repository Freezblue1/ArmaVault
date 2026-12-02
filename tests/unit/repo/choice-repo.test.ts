import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { ColumnDef } from '../../../src/core/domain/types';

describe('ChoiceRepo', () => {
  let repos: Repositories;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
  });

  it('lists items in order', async () => {
    const items = await repos.choices.items('service_status');
    expect(items.map((i) => i.key)).toEqual(['in_service', 'retired', 'prototype_only', 'unknown']);
  });

  it('reuses an existing item when quick-adding a duplicate label', async () => {
    const a = await repos.choices.quickAdd('manufacturers', 'Henschel');
    const b = await repos.choices.quickAdd('manufacturers', ' henschel');
    expect(b.id).toBe(a.id);
    expect(await repos.choices.items('manufacturers')).toHaveLength(1);
  });

  it('gives quick-added items a unique slug key', async () => {
    const a = await repos.choices.quickAdd('manufacturers', 'Škoda Works');
    expect(a.key).toBe('skoda_works');
    const b = await repos.choices.quickAdd('manufacturers', 'Skoda-Works');
    expect(b.key).toBe('skoda_works_2');
  });

  it('refuses quick-add on a closed list', async () => {
    await expect(repos.choices.quickAdd('service_status', 'Mothballed')).rejects.toThrow(/does not allow/i);
  });

  it('reports whether a list accepts new choices', async () => {
    expect(await repos.choices.allowsQuickAdd('manufacturers')).toBe(true);
    expect(await repos.choices.allowsQuickAdd('service_status')).toBe(false);
  });

  it('resolves the per-type role list', () => {
    const role: ColumnDef = { key: 'role', label: 'Role', kind: 'choice', config: { listByType: 'roles' } };
    expect(repos.choices.listKeyFor(role, 'aircraft')).toBe('roles_aircraft');
    const fam: ColumnDef = { key: 'family', label: 'Family', kind: 'choice', config: { list: 'families' } };
    expect(repos.choices.listKeyFor(fam, 'tank')).toBe('families');
  });
});
