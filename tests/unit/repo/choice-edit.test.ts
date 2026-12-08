import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { CardData, ColumnDef, Row } from '../../../src/core/domain/types';
import type { LibraryQuery } from '../../../src/core/search/query-types';
import { rewriteChoiceValues, rewriteQueryChoice } from '../../../src/core/repo/choice-rewrite';
import { installBuiltins } from '../../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';

const byName = { path: 'name', dir: 'asc' } as const;

describe('rewriteChoiceValues', () => {
  let repos: Repositories;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
  });
  const listOf = (typeKey: string) => (def: ColumnDef) => repos.choices.listKeyFor(def, typeKey);

  it('rewrites a multi top-level value', async () => {
    const tank = await repos.cardTypes.get('tank');
    const r = rewriteChoiceValues(tank, { manufacturers: { v: ['henschel_sohn'] } }, 'manufacturers', 'henschel_sohn', 'henschel', listOf('tank'));
    expect(r.changed).toBe(true);
    expect(r.data.manufacturers!.v).toEqual(['henschel']);
  });

  it('merge collapses a multi value that held both', async () => {
    const tank = await repos.cardTypes.get('tank');
    const r = rewriteChoiceValues(tank, { manufacturers: { v: ['henschel', 'henschel_sohn'] } }, 'manufacturers', 'henschel_sohn', 'henschel', listOf('tank'));
    expect(r.data.manufacturers!.v).toEqual(['henschel']);
  });

  it('rewrites a value inside a table row', async () => {
    const gun = await repos.cardTypes.get('gun');
    const data: CardData = { ammunition: { v: [{ _id: 'r1', ammo_type: { v: 'he' } }, { _id: 'r2', ammo_type: { v: 'ap' } }] } };
    const r = rewriteChoiceValues(gun, data, 'ammo_types', 'he', 'heat', listOf('gun'));
    const rows = r.data.ammunition!.v as Row[];
    expect(rows.map((x) => (x.ammo_type as { v: string }).v)).toEqual(['heat', 'ap']);
    expect((data.ammunition!.v as Row[])[0]!.ammo_type).toEqual({ v: 'he' });
  });

  it('follows the per-type roles list', async () => {
    const tank = await repos.cardTypes.get('tank');
    const r = rewriteChoiceValues(tank, { role: { v: 'medium' } }, 'roles_tank', 'medium', 'heavy', listOf('tank'));
    expect(r.data.role!.v).toBe('heavy');
    const other = rewriteChoiceValues(tank, { role: { v: 'medium' } }, 'roles_aircraft', 'medium', 'heavy', listOf('tank'));
    expect(other.changed).toBe(false);
  });

  it('clears single and multi values when the target is null', async () => {
    const tank = await repos.cardTypes.get('tank');
    const single = rewriteChoiceValues(tank, { role: { v: 'medium' } }, 'roles_tank', 'medium', null, listOf('tank'));
    expect(single.data).not.toHaveProperty('role');
    const multi = rewriteChoiceValues(tank, { manufacturers: { v: ['a', 'b'] } }, 'manufacturers', 'a', null, listOf('tank'));
    expect(multi.data.manufacturers!.v).toEqual(['b']);
    const empty = rewriteChoiceValues(tank, { manufacturers: { v: ['a'] } }, 'manufacturers', 'a', null, listOf('tank'));
    expect(empty.data).not.toHaveProperty('manufacturers');
  });

  it('leaves values of other lists alone', async () => {
    const tank = await repos.cardTypes.get('tank');
    const r = rewriteChoiceValues(tank, { manufacturers: { v: ['he'] } }, 'ammo_types', 'he', 'heat', listOf('tank'));
    expect(r.changed).toBe(false);
    expect(r.data.manufacturers!.v).toEqual(['he']);
  });
});

describe('rewriteQueryChoice', () => {
  it('rewrites nested row conditions and drops emptied ones', () => {
    const q: LibraryQuery = {
      conditions: [
        { kind: 'choice', paths: ['manufacturers'], anyOf: ['a'] },
        { kind: 'row', rows: 'ammunition', where: [{ kind: 'choice', paths: ['ammunition.ammo_type'], anyOf: ['a', 'b'] }] },
        { kind: 'choice', paths: ['other'], anyOf: ['a'] },
      ],
      sort: byName,
    };
    const paths = new Set(['manufacturers', 'ammunition.ammo_type']);
    const merged = rewriteQueryChoice(q, paths, 'a', 'b');
    expect(merged.changed).toBe(true);
    expect(merged.query.conditions[0]).toEqual({ kind: 'choice', paths: ['manufacturers'], anyOf: ['b'] });
    expect(merged.query.conditions[1]).toEqual({ kind: 'row', rows: 'ammunition', where: [{ kind: 'choice', paths: ['ammunition.ammo_type'], anyOf: ['b'] }] });
    expect(merged.query.conditions[2]).toEqual({ kind: 'choice', paths: ['other'], anyOf: ['a'] });
    const cleared = rewriteQueryChoice(q, paths, 'a', null);
    expect(cleared.query.conditions).toHaveLength(2);
    expect(cleared.query.conditions[0]).toEqual({ kind: 'row', rows: 'ammunition', where: [{ kind: 'choice', paths: ['ammunition.ammo_type'], anyOf: ['b'] }] });
  });
});

describe('ChoiceRepo editing', () => {
  let repos: Repositories;
  let db: SqlDriver;
  beforeEach(async () => {
    ({ repos, db } = await makeTestRepos());
  });

  it('merges items across cards, saved filters and aliases', async () => {
    const henschel = await repos.choices.quickAdd('manufacturers', 'Henschel');
    const sohn = await repos.choices.quickAdd('manufacturers', 'Henschel & Sohn');
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { manufacturers: { v: [sohn.key] } } });
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { manufacturers: { v: [sohn.key] } } });
    await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { manufacturers: { v: [henschel.key] } } });
    const smart = await repos.smart.save('Henschel', { conditions: [{ kind: 'choice', paths: ['manufacturers'], anyOf: [sohn.key] }], sort: byName });

    expect(await repos.choices.merge(sohn.id, henschel.id)).toEqual({ cards: 2, smartCollections: 1 });

    const found = await repos.library.search({ conditions: [{ kind: 'choice', paths: ['manufacturers'], anyOf: ['henschel'] }], sort: byName });
    expect(found.total).toBe(3);
    const tiger = (await repos.cards.list()).find((c) => c.name === 'Tiger I')!;
    expect((await repos.cards.get(tiger.id))!.data.manufacturers!.v).toEqual(['henschel']);
    expect((await repos.smart.get(smart.id))!.query.conditions[0]).toEqual({ kind: 'choice', paths: ['manufacturers'], anyOf: ['henschel'] });
    expect((await repos.choices.items('manufacturers')).map((i) => i.label)).toEqual(['Henschel']);
    expect((await repos.choices.quickAdd('manufacturers', 'henschel & sohn')).id).toBe(henschel.id);
    expect(await repos.choices.aliases(henschel.id)).toEqual(['Henschel & Sohn']);
    expect((await repos.choices.items('manufacturers'))[0]!.aliases).toEqual(['Henschel & Sohn']);
    await repos.choices.removeAlias(henschel.id, 'Henschel & Sohn');
    expect(await repos.choices.aliases(henschel.id)).toEqual([]);
  });

  it('removes an item in use, clearing it', async () => {
    const x = await repos.choices.quickAdd('manufacturers', 'X');
    const card = await repos.cards.create({ typeKey: 'tank', name: 'T', data: { manufacturers: { v: [x.key] } } });
    expect(await repos.choices.removalImpact(x.id)).toEqual({ cards: 1, smartCollections: 0 });
    expect(await repos.choices.removeItem(x.id)).toEqual({ cards: 1, smartCollections: 0 });
    expect((await repos.cards.get(card.id))!.data).not.toHaveProperty('manufacturers');
    expect(await repos.choices.items('manufacturers')).toEqual([]);
    expect((await repos.choices.addItem('manufacturers', 'X')).key).toBe('x_2');
  });

  it('usage counts live cards, tables included', async () => {
    await repos.cards.create({ typeKey: 'gun', name: 'KwK 36', data: { ammunition: { v: [{ _id: 'r1', ammo_type: { v: 'apcbc' } }, { _id: 'r2', ammo_type: { v: 'apcbc' } }] } } });
    const gone = await repos.cards.create({ typeKey: 'gun', name: 'KwK 40', data: { ammunition: { v: [{ _id: 'r1', ammo_type: { v: 'apcbc' } }] } } });
    await repos.cards.softDelete(gone.id);
    const usage = await repos.choices.usage('ammo_types');
    expect(usage.apcbc).toBe(1);
    expect(usage.he ?? 0).toBe(0);
  });

  it('edits items and lists', async () => {
    const a = await repos.choices.addItem('suspension', 'Torsion bar');
    const b = await repos.choices.addItem('suspension', 'Christie');
    await expect(repos.choices.addItem('suspension', 'christie')).rejects.toThrow(/already/i);
    await repos.choices.renameItem(a.id, 'Torsion bars');
    await repos.choices.moveItem(b.id, 0);
    await repos.choices.setColor(a.id, '#ff0000');
    const items = await repos.choices.items('suspension');
    expect(items.map((i) => i.label)).toEqual(['Christie', 'Torsion bars']);
    expect(items[1]!.color).toBe('#ff0000');

    const key = await repos.choices.createList('Hull types');
    expect(key).toBe('hull_types');
    expect(await repos.choices.allowsQuickAdd('hull_types')).toBe(true);
    await repos.choices.setQuickAdd('hull_types', false);
    expect(await repos.choices.allowsQuickAdd('hull_types')).toBe(false);

    await expect(repos.choices.deleteList('ammo_types')).rejects.toThrow('Built-in lists can’t be deleted');
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', category: 'vehicle', icon: 'ship' });
    const ship = await repos.cardTypes.get('ship');
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    await repos.typeEdit.addField(hull.key, { label: 'Hull type', kind: 'choice', config: { list: 'hull_types' } });
    await expect(repos.choices.deleteList('hull_types')).rejects.toThrow('This list is used by Ship › Hull type');
    expect(ship.key).toBe('ship');

    const lists = await repos.choices.lists();
    expect(lists.find((l) => l.key === 'hull_types')!.usedBy).toEqual(['Ship › Hull type']);
    expect(lists.find((l) => l.key === 'roles_tank')!.name).toBe('Roles — Tank');
    expect(lists.find((l) => l.key === 'manufacturers')!.usedBy).toContain('Tank › Manufacturers');

    const spare = await repos.choices.createList('Spare');
    await repos.choices.deleteList(spare);
    expect((await repos.choices.lists()).some((l) => l.key === spare)).toBe(false);
  });

  it('the installer does not bring back a merged built-in item', async () => {
    const items = await repos.choices.items('ammo_types');
    const he = items.find((i) => i.key === 'he')!;
    const heat = items.find((i) => i.key === 'heat')!;
    await repos.choices.merge(he.id, heat.id);
    await installBuiltins(db, defaultIdGen, defaultClock);
    expect((await repos.choices.items('ammo_types')).some((i) => i.key === 'he')).toBe(false);
  });
});

describe('ChoiceRepo filter paths', () => {
  it('lists the top-level paths a list is used at', async () => {
    const { repos } = await makeTestRepos();
    expect(await repos.choices.filterPaths('manufacturers')).toEqual(['manufacturers']);
    expect(await repos.choices.filterPaths('ammo_types')).toEqual([]);
    expect(await repos.choices.filterPaths('roles_tank')).toEqual(['role']);
  });
});
