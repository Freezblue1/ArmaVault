import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import { pngBytes } from '../../helpers/images';
import type { Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { CardData } from '../../../src/core/domain/types';

let repos: Repositories;
let db: SqlDriver;
let cleanup: () => void;
let mediaDir: string;
let clock: ReturnType<typeof manualClock>;
const DAY = 86_400_000;

beforeEach(async () => {
  clock = manualClock('2026-12-15T10:00:00.000Z');
  ({ repos, db, cleanup, mediaDir } = await makeTestRepos({ clock }));
});
afterEach(() => cleanup());

const tank = (name: string, data?: CardData) => repos.cards.create({ typeKey: 'tank', name, data });
const pngFiles = (): string[] => {
  if (!existsSync(mediaDir)) return [];
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name.endsWith('.png')) out.push(e.name);
    }
  };
  walk(mediaDir);
  return out;
};
const n = async (sql: string, args: string[] = []) => (await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`, args))[0]!.n;

describe('TrashRepo.purge', () => {
  it('leaves alone an item that is no longer in the Trash (a stale row after Undo)', async () => {
    const a = await tank('Tiger II');
    const p = await tank('Panther');
    const pic = await repos.media.add(p.id, { bytes: pngBytes(40, 20, { seed: 9 }), nameHint: 'p.png' });
    const src = await repos.sources.create({ kind: 'book', title: 'Jentz' });
    await repos.cards.softDelete(a.id);
    await repos.cards.restore(a.id);
    await repos.trash.purge([{ kind: 'card', id: a.id }, { kind: 'picture', id: pic.id }, { kind: 'source', id: src.id }]);
    expect(await n('card WHERE id = ?', [a.id])).toBe(1);
    expect(await n('card_media WHERE id = ?', [pic.id])).toBe(1);
    expect(await n('source WHERE id = ?', [src.id])).toBe(1);
    expect(pngFiles().length).toBeGreaterThan(0);
  });

  it('deletes a card forever with everything hanging off it', async () => {
    const a = await tank('Tiger II');
    const b = await tank('Tiger I');
    await repos.media.add(a.id, { bytes: pngBytes(40, 20, { seed: 7 }), nameHint: 'a.png' });
    const tag = await repos.tags.create('Heavy');
    await repos.tags.addToCards(tag.id, [a.id]);
    const coll = await repos.collections.create('German');
    await repos.collections.addCards(coll.id, [a.id]);
    await repos.relations.add({ typeKey: 'successor_of', fromId: a.id, toId: b.id });
    const cmp = await repos.comparisons.create('Tigers', [a.id, b.id]);
    await repos.cards.softDelete(a.id);
    expect(pngFiles().length).toBeGreaterThan(0);

    await repos.trash.purge([{ kind: 'card', id: a.id }]);
    for (const t of ['card WHERE id = ?', 'card_media WHERE card_id = ?', 'relation WHERE from_card_id = ? OR to_card_id = ?',
      'card_tag WHERE card_id = ?', 'collection_card WHERE card_id = ?', 'card_index WHERE card_id = ?',
      'citation_index WHERE card_id = ?', 'card_ref WHERE card_id = ?', 'card_fts WHERE card_id = ?']) {
      expect(await n(t, t.includes('OR') ? [a.id, a.id] : [a.id]), t).toBe(0);
    }
    expect((await repos.comparisons.get(cmp.id))!.cardIds).toEqual([b.id]);
    expect(pngFiles()).toEqual([]);
    expect(await repos.trash.list()).toEqual([]);
  });

  it('keeps links to a purged card in other cards', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const tiger = await tank('Tiger I');
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
    await repos.cards.softDelete(gun.id);
    expect((await repos.trash.impact([{ kind: 'card', id: gun.id }])).linkedFrom).toBe(1);
    await repos.trash.purge([{ kind: 'card', id: gun.id }]);
    const t = (await repos.cards.get(tiger.id))!;
    expect(t.data.main_guns).toMatchObject({ v: [{ gun: { v: gun.id } }] });
    expect(await repos.cards.get(gun.id, { includeDeleted: true })).toBeNull();
  });

  it('deletes a source forever even when a picture in the Trash names it (Review Focus 4)', async () => {
    const card = await tank('Panther', { combat_weight: { v: 44.8 } });
    const s = await repos.sources.create({ kind: 'book', title: 'Panzer Tracts' });
    await repos.cards.setCitations(card.id, { field: 'combat_weight' }, [{ sourceId: s.id, page: '12' }]);
    const pic = await repos.media.add(card.id, { bytes: pngBytes(40, 20), nameHint: 'p.png' });
    await repos.media.update(pic.id, { sourceId: s.id });
    await repos.media.remove(pic.id);
    await repos.sources.remove(s.id);

    await expect(repos.trash.purge([{ kind: 'source', id: s.id }])).resolves.toBeUndefined();
    await repos.trash.restore([{ kind: 'picture', id: pic.id }]);
    expect((await repos.media.forCard(card.id))[0]!.sourceId).toBeNull();
    expect((await repos.cards.get(card.id))!.data.combat_weight).toEqual({ v: 44.8, cites: [{ sourceId: s.id, page: '12' }] });
  });

  it('deletes a picture forever, unsetting it as cover', async () => {
    const card = await tank('Panther');
    const pic = await repos.media.add(card.id, { bytes: pngBytes(40, 20), nameHint: 'p.png' });
    await repos.media.saveAnnotation(pic.id, []);
    await repos.cards.softDelete(card.id);
    await db.execute('UPDATE card_media SET deleted_at = ? WHERE id = ?', [clock(), pic.id]);
    await repos.trash.purge([{ kind: 'picture', id: pic.id }]);
    expect(await n('card_media')).toBe(0);
    expect(await n('annotation')).toBe(0);
    expect(await db.query('SELECT cover_media_id FROM card WHERE id = ?', [card.id])).toEqual([{ cover_media_id: null }]);
  });

  it('counts what a purge affects', async () => {
    const s = await repos.sources.create({ kind: 'book', title: 'Panzer Tracts' });
    for (let i = 0; i < 6; i++) {
      const c = await tank(`T${i}`, { combat_weight: { v: 40 + i } });
      await repos.cards.setCitations(c.id, { field: 'combat_weight' }, [{ sourceId: s.id }]);
    }
    await repos.sources.remove(s.id);
    expect(await repos.trash.impact([{ kind: 'source', id: s.id }])).toMatchObject({ citations: 6, cards: 0, pictures: 0, other: 1 });

    const tag = await repos.tags.create('Heavy');
    await repos.smart.save('Heavy ones', { conditions: [{ kind: 'tag', anyOf: [tag.id] }], sort: { path: '$name', dir: 'asc' } });
    await repos.tags.remove(tag.id);
    expect(await repos.trash.impact([{ kind: 'tag', id: tag.id }])).toMatchObject({ smart: 1, other: 1 });

    const a = await tank('With pictures');
    await repos.media.add(a.id, { bytes: pngBytes(10, 10, { seed: 1 }) });
    await repos.media.add(a.id, { bytes: pngBytes(10, 10, { seed: 2 }) });
    await repos.cards.softDelete(a.id);
    expect(await repos.trash.impact([{ kind: 'card', id: a.id }])).toMatchObject({ cards: 1, pictures: 2 });
  });

  it('empties everything', async () => {
    const a = await tank('A');
    const coll = await repos.collections.create('C');
    await repos.cards.softDelete(a.id);
    await repos.collections.remove(coll.id);
    await repos.trash.empty();
    expect(await repos.trash.list()).toEqual([]);
    expect(await n('card')).toBe(0);
    expect(await n('collection')).toBe(0);
  });

  it('reports the Trash size', async () => {
    const a = await tank('A');
    const p = await repos.media.add(a.id, { bytes: pngBytes(40, 20, { seed: 3 }) });
    const kept = await repos.media.add(a.id, { bytes: pngBytes(40, 20, { seed: 4 }) });
    await repos.media.remove(p.id);
    const size = await repos.trash.size();
    const [row] = await db.query<{ bytes: number }>('SELECT m.bytes FROM media m JOIN card_media cm ON cm.media_id = m.id WHERE cm.id = ?', [p.id]);
    expect(size).toEqual({ items: 1, mediaBytes: row!.bytes });
    void kept;
  });

  it('waits while the maintenance lock is held', async () => {
    const a = await tank('A');
    await repos.cards.softDelete(a.id);
    let release!: () => void;
    const held = repos.maintenanceLock.run(() => new Promise<void>((r) => (release = r)));
    let done = false;
    const p = repos.trash.purge([{ kind: 'card', id: a.id }]).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 30));
    expect(done).toBe(false);
    release();
    await held;
    await p;
    expect(done).toBe(true);
  });
});

describe('MediaRepo.cleanup', () => {
  it('no longer purges removed pictures after 30 days', async () => {
    const a = await tank('A');
    const p = await repos.media.add(a.id, { bytes: pngBytes(40, 20) });
    await repos.media.remove(p.id);
    clock.advance(31 * DAY);
    await repos.media.cleanup();
    expect((await repos.trash.list()).map((i) => i.id)).toEqual([p.id]);
    await repos.trash.restore([{ kind: 'picture', id: p.id }]);
    expect(await repos.media.forCard(a.id)).toHaveLength(1);
    expect(pngFiles().length).toBeGreaterThan(0);
  });
});
