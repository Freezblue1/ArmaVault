import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import { jpegBytes, pngBytes, svgBytes } from '../../helpers/images';
import { makeTempDir } from '../../helpers/tmp';
import { MediaError } from '../../../src/core/repo/media-repo';
import type { AnnotationShape } from '../../../src/core/annotation/shapes';
import type { Repositories } from '../../../src/core/repo';
import type { MediaStore } from '../../../src/core/media/store';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
}

async function setup(clock = manualClock()) {
  const t = await makeTestRepos({ clock });
  cleanups.push(t.cleanup);
  const card = await t.repos.cards.create({ typeKey: 'tank', name: 'Panther' });
  return { ...t, clock, card };
}

const cover = async (repos: Repositories, cardId: string) => (await repos.media.forCard(cardId)).find((i) => i.isCover)?.id ?? null;

describe('galleries', () => {
  it('adds from bytes and from a file; the first image becomes the cover', async () => {
    const { repos, card } = await setup();
    const tmp = makeTempDir();
    cleanups.push(tmp.cleanup);
    const path = join(tmp.dir, 'side.jpg');
    writeFileSync(path, jpegBytes(1200, 800));

    const a = await repos.media.add(card.id, { bytes: pngBytes(40, 20), nameHint: 'paste.png' });
    const b = await repos.media.add(card.id, { path });
    expect(a).toMatchObject({ width: 40, height: 20, caption: '', credit: '', date: null, license: '', licenseUrl: '', sourceId: null, isCover: true, annotated: false });
    expect(b).toMatchObject({ width: 1200, height: 800, isCover: false });
    // Small originals serve every size; larger ones get thumbnails.
    expect(a.thumb).toBe(a.original);
    expect(b.thumb).toMatch(/thumbs\/[0-9a-f]{64}_320\.jpg$/);
    expect(b.view).toBe(b.original);
    expect((await repos.media.forCard(card.id)).map((i) => i.id)).toEqual([a.id, b.id]);
    expect((await repos.cards.get(card.id))!.cover).toEqual({ thumb: a.thumb });
  });

  it('applies EXIF orientation to the reported size', async () => {
    const { repos, card } = await setup();
    const img = await repos.media.add(card.id, { bytes: jpegBytes(800, 400, { orientation: 6 }) });
    expect([img.width, img.height]).toEqual([400, 800]);
  });

  it('orders by sort and moves before another or to the end', async () => {
    const { repos, card } = await setup();
    const [a, b, c] = [
      await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 1 }) }),
      await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 2 }) }),
      await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 3 }) }),
    ];
    const order = async () => (await repos.media.forCard(card.id)).map((i) => i.id);
    await repos.media.move(c.id, a.id);
    expect(await order()).toEqual([c.id, a.id, b.id]);
    await repos.media.move(c.id, null);
    expect(await order()).toEqual([a.id, b.id, c.id]);
    await repos.media.move(a.id, c.id);
    expect(await order()).toEqual([b.id, a.id, c.id]);
    for (let i = 0; i < 60; i++) await repos.media.move(i % 2 ? a.id : c.id, b.id); // squeezes the gap many times
    expect(new Set(await order()).size).toBe(3);
  });

  it('refuses the same picture twice on one card but shares the file between cards', async () => {
    const { db, repos, card } = await setup();
    const other = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const bytes = pngBytes(30, 30);
    await repos.media.add(card.id, { bytes });
    const err = await repos.media.add(card.id, { bytes }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MediaError);
    expect(err).toMatchObject({ code: 'duplicate', message: 'Already in this gallery' });
    await repos.media.add(other.id, { bytes });
    expect(await db.query('SELECT COUNT(*) AS n FROM media')).toEqual([{ n: 1 }]);
    expect(await db.query('SELECT COUNT(*) AS n FROM card_media')).toEqual([{ n: 2 }]);
  });

  it('a removed picture added again comes back with its details, but not as cover', async () => {
    const { repos, card } = await setup();
    const bytes = pngBytes(30, 30, { seed: 1 });
    const a = await repos.media.add(card.id, { bytes });
    const b = await repos.media.add(card.id, { bytes: pngBytes(30, 30, { seed: 2 }) });
    await repos.media.update(a.id, { caption: ' Side view ', credit: 'Bundesarchiv', date: { y: 1944 } });
    const shapes: AnnotationShape[] = [{ id: 's1', type: 'number', x: 5, y: 5, n: 1, color: 'alert' }];
    await repos.media.saveAnnotation(a.id, shapes);

    expect(await repos.media.remove(a.id)).toMatchObject({ wasCover: true });
    expect(await cover(repos, card.id)).toBe(b.id);
    const again = await repos.media.add(card.id, { bytes });
    expect(again).toMatchObject({ id: a.id, caption: 'Side view', credit: 'Bundesarchiv', date: { y: 1944 }, isCover: false, annotated: true });
    expect(await repos.media.annotation(a.id)).toEqual(shapes);
    expect((await repos.media.forCard(card.id)).map((i) => i.id)).toEqual([a.id, b.id]);
  });

  it('removing the cover picks the next image; restore brings an image back', async () => {
    const { repos, card } = await setup();
    const a = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 1 }) });
    const b = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 2 }) });
    const c = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 3 }) });
    await repos.media.setCover(card.id, b.id);
    await repos.media.remove(b.id);
    expect(await cover(repos, card.id)).toBe(c.id);
    await repos.media.restore(b.id);
    expect((await repos.media.forCard(card.id)).map((i) => i.id)).toEqual([a.id, b.id, c.id]);
    expect(await cover(repos, card.id)).toBe(c.id);
    await repos.media.remove(a.id);
    await repos.media.remove(b.id);
    expect(await repos.media.remove(c.id)).toMatchObject({ wasCover: true });
    expect((await repos.cards.get(card.id))!.cover).toBeNull();
    await repos.media.setCover(card.id, null);
    await expect(repos.media.setCover(card.id, 'nope')).rejects.toThrow();
  });

  it('refuses SVG, garbage and truncated files without leaving rows or files', async () => {
    const { db, repos, card, mediaDir } = await setup();
    for (const bytes of [svgBytes, new TextEncoder().encode('hello'), pngBytes(50, 50).slice(0, 40), new Uint8Array()]) {
      const err = await repos.media.add(card.id, { bytes }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(MediaError);
      expect((err as MediaError).code).toBe('refused');
    }
    const full = jpegBytes(100, 100);
    await expect(repos.media.add(card.id, { bytes: full.slice(0, full.length - 2) })).rejects.toThrow(/damaged/);
    expect(await db.query('SELECT COUNT(*) AS n FROM media')).toEqual([{ n: 0 }]);
    expect(files(mediaDir)).toEqual([]);
  });

  it('cleanup removes only unused and stray files; removed images stay restorable', async () => {
    const clock = manualClock('2026-01-01T00:00:00.000Z');
    const { db, repos, card, mediaDir } = await setup(clock);
    const old = await repos.media.add(card.id, { bytes: pngBytes(400, 400, { seed: 1 }) });
    await repos.media.saveAnnotation(old.id, []);
    await repos.media.remove(old.id);
    clock.advance(60 * 86_400_000);
    const kept = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 3 }) });
    await db.execute("INSERT INTO media (id, sha256, ext, mime, width, height, bytes, created_at, updated_at) VALUES ('orphan', ?, 'png', 'image/png', 1, 1, 1, '', '')", ['f'.repeat(64)]);
    writeFileSync(join(mediaDir, 'stray.txt'), 'x'); // not a media file: left alone

    expect(await repos.media.cleanup()).toEqual({ removed: 1 });
    expect(await db.query('SELECT id FROM card_media ORDER BY sort')).toEqual([{ id: old.id }, { id: kept.id }]);
    expect(await db.query('SELECT COUNT(*) AS n FROM media')).toEqual([{ n: 2 }]);
    expect(await db.query('SELECT COUNT(*) AS n FROM annotation')).toEqual([{ n: 1 }]);
    expect(files(mediaDir).filter((f) => f.endsWith('.png'))).toHaveLength(2);
    await repos.media.restore(old.id);
    expect((await repos.media.forCard(card.id)).map((i) => i.id)).toEqual([old.id, kept.id]);
  });

  it('saves annotations and reports which images have them', async () => {
    const { repos, card } = await setup();
    const a = await repos.media.add(card.id, { bytes: pngBytes(10, 10) });
    expect(await repos.media.annotation(a.id)).toEqual([]);
    const shapes: AnnotationShape[] = [
      { id: 'z', type: 'zone', rect: { x: 1, y: 2, w: 3, h: 4 }, points: null, label: { kind: 'linked', path: 'armor.thickness', rowKey: 'armor:r1' }, color: 'olive' },
    ];
    await repos.media.saveAnnotation(a.id, shapes);
    await repos.media.saveAnnotation(a.id, shapes);
    expect(await repos.media.annotation(a.id)).toEqual(shapes);
    expect((await repos.media.forCard(card.id))[0]!.annotated).toBe(true);
  });

  it('library items and graph boxes carry the cover thumbnail', async () => {
    const { repos, card } = await setup();
    const img = await repos.media.add(card.id, { bytes: pngBytes(500, 300) });
    const lib = await repos.library.search({ conditions: [], sort: { path: 'name', dir: 'asc' } });
    expect(lib.items.find((i) => i.id === card.id)!.cover).toEqual({ thumb: img.thumb });
    expect((await repos.graph.describe([card.id]))[0]!.cover).toEqual({ thumb: img.thumb });
  });

  it('a source used only by an image counts once and is listed as an image', async () => {
    const { repos, card } = await setup();
    const s = await repos.sources.create({ kind: 'website', title: 'Archive' });
    const a = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 1 }) });
    const b = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 2 }) });
    await repos.media.update(a.id, { sourceId: s.id });
    await repos.media.update(b.id, { sourceId: s.id, caption: 'Turret' });
    expect(await repos.sources.usage(s.id)).toBe(2);
    expect((await repos.sources.citedBy(s.id)).map((x) => [x.label, x.location])).toEqual([['Image 1', 'image'], ['Turret', 'image']]);
    await repos.media.remove(b.id);
    expect(await repos.sources.usage(s.id)).toBe(1);
  });

  it('imports several pictures at once, while cleanup waits for them to finish', async () => {
    const { repos, card } = await setup();
    const store = (repos.media as unknown as { store: MediaStore }).store;
    const real = store.importBytes.bind(store);
    let started = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    store.importBytes = async (bytes, hint) => {
      started++;
      await gate;
      return real(bytes, hint);
    };
    const a = repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 21 }) });
    const b = repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 22 }) });
    let cleaned = false;
    const c = repos.media.cleanup().then(() => (cleaned = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(started).toBe(2); // both decoding at the same time
    expect(cleaned).toBe(false);
    release();
    await Promise.all([a, b, c]);
    expect(await repos.media.forCard(card.id)).toHaveLength(2);
    // Same picture twice at once: one is added, the other refused.
    const twice = await Promise.allSettled([1, 2].map(() => repos.media.add(card.id, { bytes: pngBytes(12, 12, { seed: 23 }) })));
    expect(twice.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await repos.media.forCard(card.id)).toHaveLength(3);
  });
});
