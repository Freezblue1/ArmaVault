import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import { pngBytes } from '../../helpers/images';
import type { Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';

let repos: Repositories;
let db: SqlDriver;
let cleanup: () => void;
let clock: ReturnType<typeof manualClock>;
const MIN = 60_000;

beforeEach(async () => {
  clock = manualClock('2026-12-15T10:00:00.000Z');
  ({ repos, db, cleanup } = await makeTestRepos({ clock }));
});
afterEach(() => cleanup());

async function tank(name: string) {
  return repos.cards.create({ typeKey: 'tank', name });
}

describe('TrashRepo.list', () => {
  it('lists everything the owner deleted, newest first', async () => {
    const a = await tank('Tiger II');
    const b = await tank('Tiger I');
    const pic = await repos.media.add(b.id, { bytes: pngBytes(40, 20), nameHint: 'p.png' });
    const source = await repos.sources.create({ kind: 'book', title: 'Panzer Tracts' });
    const coll = await repos.collections.create('Heavy tanks');
    const smart = await repos.smart.save('Germans', { conditions: [], sort: { path: '$name', dir: 'asc' } });
    const tag = await repos.tags.create('Favourite');
    const cmp = await repos.comparisons.create('Tigers', [a.id, b.id]);
    const layout = await repos.graph.create('Family');
    const rel = await repos.relations.add({ typeKey: 'successor_of', fromId: a.id, toId: b.id });
    const rt = await repos.relations.createType({ label: 'Fought alongside', inverseLabel: 'Fought beside', symmetric: false });
    await repos.relations.add({ typeKey: rt.key, fromId: a.id, toId: b.id });
    await repos.relations.add({ typeKey: rt.key, fromId: b.id, toId: a.id });
    const list = await repos.choices.createList('Paint schemes');

    const steps: (() => Promise<unknown>)[] = [
      () => repos.cards.softDelete(a.id),
      () => repos.media.remove(pic.id),
      () => repos.sources.remove(source.id),
      () => repos.collections.remove(coll.id),
      () => repos.smart.remove(smart.id),
      () => repos.tags.remove(tag.id),
      () => repos.comparisons.remove(cmp.id),
      () => repos.graph.remove(layout),
      () => repos.relations.remove(rel),
      () => repos.relations.deleteType(rt.id),
      () => repos.choices.deleteList(list),
    ];
    for (const s of steps) {
      clock.advance(MIN);
      await s();
    }

    const items = await repos.trash.list();
    expect(items.map((i) => i.kind)).toEqual([
      'choiceList', 'relationType', 'relation', 'layout', 'comparison', 'tag', 'smart', 'collection', 'source', 'picture', 'card',
    ]);
    expect(items.find((i) => i.kind === 'relationType')!.detail).toBe('and 2 relations');
    expect(items.find((i) => i.kind === 'picture')!.detail).toBe('Tiger I');
    expect(items.find((i) => i.kind === 'card')).toMatchObject({ label: 'Tiger II', typeKey: 'tank' });
    expect(await repos.trash.count()).toBe(11);
  });

  it('leaves out side effects, but lists a sample card deleted on its own', async () => {
    const c = await tank('T-34');
    const coll = await repos.collections.create('Soviet');
    await repos.collections.addCards(coll.id, [c.id]);
    await repos.collections.remove(coll.id);
    expect((await repos.trash.list()).map((i) => i.kind)).toEqual(['collection']);
    // Only "Delete sample data" bypasses the Trash (it purges); one sample card deleted is restorable.
    await db.execute('UPDATE card SET is_sample = 1 WHERE id = ?', [c.id]);
    await repos.cards.softDelete(c.id);
    expect((await repos.trash.list()).map((i) => i.kind).sort()).toEqual(['card', 'collection']);
    expect(await repos.trash.count()).toBe(2);
    await repos.trash.restore([{ kind: 'card', id: c.id }]);
    expect(await repos.cards.get(c.id)).not.toBeNull();
  });

  it('filters by group and text', async () => {
    const a = await tank('Tiger II');
    const s = await repos.sources.create({ kind: 'book', title: 'Tigers in combat' });
    await repos.cards.softDelete(a.id);
    clock.advance(MIN);
    await repos.sources.remove(s.id);
    expect((await repos.trash.list({ group: 'cards' })).map((i) => i.label)).toEqual(['Tiger II']);
    expect((await repos.trash.list({ group: 'sources' })).map((i) => i.label)).toEqual(['Tigers in combat']);
    expect((await repos.trash.list({ q: 'TIG' })).map((i) => i.label)).toEqual(['Tigers in combat', 'Tiger II']);
    expect(await repos.trash.list({ q: 'panther' })).toEqual([]);
  });
});

describe('TrashRepo.restore', () => {
  it('restores a card with its gallery, tags, memberships and relations', async () => {
    const a = await tank('Tiger II');
    const b = await tank('Tiger I');
    await repos.media.add(a.id, { bytes: pngBytes(40, 20), nameHint: 'p.png' });
    const tag = await repos.tags.create('Favourite');
    await repos.tags.addToCards(tag.id, [a.id]);
    const coll = await repos.collections.create('Heavy');
    await repos.collections.addCards(coll.id, [a.id]);
    await repos.relations.add({ typeKey: 'successor_of', fromId: a.id, toId: b.id });
    await repos.cards.softDelete(a.id);

    await repos.trash.restore([{ kind: 'card', id: a.id }]);
    expect(await repos.cards.get(a.id)).not.toBeNull();
    expect(await repos.media.forCard(a.id)).toHaveLength(1);
    expect((await repos.tags.forCard(a.id)).map((t) => t.name)).toEqual(['Favourite']);
    expect((await repos.collections.forCard(a.id)).map((c) => c.name)).toEqual(['Heavy']);
    expect(await repos.relations.forCard(a.id)).toHaveLength(1);
    expect(await repos.trash.count()).toBe(0);
  });

  it('restores a picture and its card together, without taking the cover', async () => {
    const a = await tank('Tiger II');
    const first = await repos.media.add(a.id, { bytes: pngBytes(40, 20, { seed: 1 }), nameHint: 'a.png' });
    const second = await repos.media.add(a.id, { bytes: pngBytes(40, 20, { seed: 2 }), nameHint: 'b.png' });
    await repos.media.remove(second.id);
    clock.advance(MIN);
    await repos.cards.softDelete(a.id);

    await repos.trash.restore([{ kind: 'picture', id: second.id }]);
    expect(await repos.cards.get(a.id)).not.toBeNull();
    const gallery = await repos.media.forCard(a.id);
    expect(gallery.map((i) => i.id).sort()).toEqual([first.id, second.id].sort());
    expect(gallery.find((i) => i.isCover)!.id).toBe(first.id);
  });

  it('restores a relation type with its relations, and a tag with its card links', async () => {
    const a = await tank('A');
    const b = await tank('B');
    const rt = await repos.relations.createType({ label: 'Fought', symmetric: true });
    await repos.relations.add({ typeKey: rt.key, fromId: a.id, toId: b.id });
    await repos.relations.deleteType(rt.id);
    const tag = await repos.tags.create('Seen');
    await repos.tags.addToCards(tag.id, [a.id, b.id]);
    await repos.tags.remove(tag.id);

    await repos.trash.restore([{ kind: 'relationType', id: rt.id }, { kind: 'tag', id: tag.id }]);
    expect(await repos.relations.forCard(a.id)).toHaveLength(1);
    expect((await repos.tags.forCard(b.id)).map((t) => t.name)).toEqual(['Seen']);
  });
});
