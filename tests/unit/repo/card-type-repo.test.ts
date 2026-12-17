import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';

describe('CardTypeRepo', () => {
  let repos: Repositories;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
  });

  it('lists types in display order with categories', async () => {
    const list = await repos.cardTypes.list();
    expect(list.map((t) => [t.key, t.category])).toEqual([
      ['tank', 'vehicle'], ['aircraft', 'vehicle'], ['gun', 'reference'], ['engine', 'reference'], ['conflict', 'reference'],
    ]);
  });

  it('loads a type with ordered groups and parsed field configs', async () => {
    const tank = await repos.cardTypes.get('tank');
    expect(tank.groups[0]!.key).toBe('tank_s01_identity');
    const armor = tank.groups.flatMap((g) => g.fields).find((f) => f.key === 'armor')!;
    expect(armor.kind).toBe('rows');
    expect((armor.config as { columns: { key: string }[] }).columns.map((c) => c.key)).toContain('effective');
  });

  it('throws for an unknown type', async () => {
    await expect(repos.cardTypes.get('ship')).rejects.toThrow(/unknown card type/i);
  });
});
