import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { TAG_COLORS } from '../../../src/core/repo/tag-repo';
import type { Repositories } from '../../../src/core/repo';
import type { LibraryQuery } from '../../../src/core/search/query-types';

describe('TagRepo', () => {
  let repos: Repositories;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
  });

  it('reuses a tag whose name matches ignoring case and spaces', async () => {
    const a = await repos.tags.create('Kursk');
    const b = await repos.tags.create(' kursk ');
    expect(b.id).toBe(a.id);
    expect(await repos.tags.list()).toHaveLength(1);
  });

  it('assigns colours from the palette in turn', async () => {
    const a = await repos.tags.create('A');
    const b = await repos.tags.create('B');
    expect(a.color).toBe(TAG_COLORS[0]);
    expect(b.color).toBe(TAG_COLORS[1]);
    await repos.tags.recolor(a.id, '#123456');
    expect((await repos.tags.list()).find((t) => t.id === a.id)!.color).toBe('#123456');
  });

  it('tags cards, lists a card’s tags and feeds the tag filter', async () => {
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const panther = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const fav = await repos.tags.create('Favorites');
    await repos.tags.addToCards(fav.id, [tiger.id, panther.id, tiger.id]);
    expect((await repos.tags.forCard(tiger.id)).map((t) => t.name)).toEqual(['Favorites']);
    const q: LibraryQuery = { conditions: [{ kind: 'tag', anyOf: [fav.id] }], sort: { path: '$name', dir: 'asc' } };
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['Panther', 'Tiger I']);
    await repos.tags.removeFromCard(fav.id, tiger.id);
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['Panther']);
    await repos.tags.addToCards(fav.id, [tiger.id]);
    expect((await repos.library.search(q)).items).toHaveLength(2);
    await repos.tags.remove(fav.id);
    expect((await repos.library.search(q)).items).toEqual([]);
    expect(await repos.tags.forCard(tiger.id)).toEqual([]);
  });

  it('renames a tag', async () => {
    const t = await repos.tags.create('Kursk');
    await repos.tags.rename(t.id, 'Battle of Kursk');
    expect((await repos.tags.list())[0]!.name).toBe('Battle of Kursk');
  });
});

describe('CollectionRepo', () => {
  let repos: Repositories;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
  });

  it('keeps one link per card and counts live cards only', async () => {
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const c = await repos.collections.create('Kursk vehicles');
    await repos.collections.addCards(c.id, [tiger.id, gun.id, tiger.id]);
    expect((await repos.collections.list())[0]).toMatchObject({ name: 'Kursk vehicles', count: 2 });
    await repos.cards.softDelete(gun.id);
    expect((await repos.collections.list())[0]!.count).toBe(1);
  });

  it('shows any card type inside a collection and supports removal and re-adding', async () => {
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const c = await repos.collections.create('Research');
    await repos.collections.addCards(c.id, [tiger.id, gun.id]);
    const q: LibraryQuery = { conditions: [{ kind: 'collection', anyOf: [c.id] }], sort: { path: '$name', dir: 'asc' } };
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['KwK 36', 'Tiger I']);
    await repos.collections.removeCards(c.id, [gun.id]);
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['Tiger I']);
    await repos.collections.addCards(c.id, [gun.id]);
    expect((await repos.library.search(q)).items).toHaveLength(2);
    expect((await repos.collections.forCard(gun.id)).map((x) => x.name)).toEqual(['Research']);
  });

  it('renames and deletes', async () => {
    const c = await repos.collections.create('To research');
    await repos.collections.rename(c.id, 'To read');
    expect((await repos.collections.list())[0]!.name).toBe('To read');
    await repos.collections.remove(c.id);
    expect(await repos.collections.list()).toEqual([]);
  });
});

describe('SmartCollectionRepo', () => {
  it('saves, updates and deletes a query exactly', async () => {
    const { repos } = await makeTestRepos();
    const q: LibraryQuery = {
      conditions: [{ kind: 'inService', from: 1942, to: 1944 }, { kind: 'text', query: 'Kursk "88' }],
      sort: { path: 'service_entry', dir: 'desc', agg: 'min' }, view: 'table', columns: ['service_entry', 'role'],
    };
    const s = await repos.smart.save('WW2 mediums', q);
    expect((await repos.smart.get(s.id))!.query).toEqual(q);
    await repos.smart.update(s.id, { name: 'WW2 Eastern Front', query: { ...q, view: 'grid' } });
    const after = (await repos.smart.list())[0]!;
    expect(after.name).toBe('WW2 Eastern Front');
    expect(after.query.view).toBe('grid');
    await repos.smart.remove(s.id);
    expect(await repos.smart.list()).toEqual([]);
    expect(await repos.smart.get(s.id)).toBeNull();
  });
});
