import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repositories } from '../../../src/core/repo';
import type { Choices, ImportPlan } from '../../../src/core/wiki/importer';
import type { FieldValue, Row } from '../../../src/core/domain/types';
import { makeTestRepos } from '../../helpers/test-db';

let repos: Repositories;
let db: Awaited<ReturnType<typeof makeTestRepos>>['db'];
let cleanup: () => void;
beforeEach(async () => ({ repos, db, cleanup } = await makeTestRepos()));
afterEach(() => cleanup());

async function plan(target: { cardId: string } | { typeKey: string }, title = 'Tiger II'): Promise<ImportPlan> {
  const p = await repos.wiki.read(target, title);
  if ('error' in p) throw new Error(`unexpected ${p.error}`);
  return p;
}
/** Every value ticked, and every "new linked card" too. */
const allTicked = (p: ImportPlan, extra: Partial<Choices> = {}): Choices => ({
  rows: p.rows.map((r) => ({ fieldKey: r.fieldKey, tick: true, pick: r.pick, createLinks: (r.links ?? []).map((l) => l.title) })),
  pictures: p.pictures.filter((x) => x.tick).map((x) => x.file),
  ...extra,
});
const counts = async () => {
  const n = async (t: string) => (await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0]!.n;
  return { cards: await n('card'), sources: await n('source'), items: await n('choice_item') };
};

describe('WikiImporter.apply', () => {
  it('creates a card with marked, cited values, both sources and the lead picture', async () => {
    const p = await plan({ typeKey: 'tank' });
    const res = await repos.wiki.apply(p, allTicked(p));
    expect(res.pictures).toEqual([{ file: p.pictures[0]!.file, ok: true }]);
    const card = (await repos.cards.get(res.cardId))!;
    expect(card.name).toBe('Tiger II');
    const sources = await repos.sources.list();
    const wp = sources.find((s) => s.url === 'https://en.wikipedia.org/wiki/Tiger_II')!;
    const wd = sources.find((s) => s.title === 'Tiger II (Q151950) — Wikidata')!;
    expect(wp).toMatchObject({ kind: 'website', title: 'Tiger II — Wikipedia', publisher: 'Wikipedia' });
    expect(wd).toMatchObject({ url: 'https://www.wikidata.org/wiki/Q151950', publisher: 'Wikidata' });
    expect(card.data.combat_weight).toMatchObject({ v: 69800, imported: { from: 'wikipedia' }, cites: [{ sourceId: wp.id }] });
    expect(card.data.combat_weight!.imported!.ref).toMatch(/^Tiger II@\d+$/);
    expect(card.data.service_entry).toMatchObject({ v: { y: 1944 }, imported: { from: 'wikidata', ref: 'Q151950' }, cites: [{ sourceId: wd.id }] });
    expect(res.values).toBe(p.rows.length);
    expect((await repos.cards.list({ typeKeys: ['engine'] })).map((c) => c.name)).toEqual(['Maybach HL 230 P30']);
    const [img] = await repos.media.forCard(card.id);
    expect(img!.license).not.toBe('');
    expect(img!.credit).toMatch(/ via Wikimedia Commons$/);
    expect(img!.sourceId).toBe(wp.id);
  });

  it('finds nothing new on re-import and reuses the sources', async () => {
    const p = await plan({ typeKey: 'tank' });
    const { cardId } = await repos.wiki.apply(p, allTicked(p, { pictures: [] }));
    const before = (await repos.sources.list()).length;
    const again = await plan({ cardId });
    expect(again.rows.filter((r) => r.status === 'empty')).toEqual([]);
    expect(again.same).toBeGreaterThan(10);
    await repos.wiki.apply(again, allTicked(again, { pictures: [] }));
    expect((await repos.sources.list()).length).toBe(before);
  });

  it('spots a card already imported from the same article, under another name and title (Review Focus 3)', async () => {
    const p = await plan({ typeKey: 'tank' });
    const { cardId } = await repos.wiki.apply(p, allTicked(p, { pictures: [] }));
    await repos.cards.rename(cardId, 'Königstiger');
    expect((await plan({ typeKey: 'tank' }, 'King Tiger')).existingCardId).toBe(cardId);
  });

  it('writes nothing when any step fails', async () => {
    const p = await plan({ typeKey: 'tank' });
    
    const before = await counts();
    vi.spyOn(repos.cards, 'replaceData').mockRejectedValueOnce(new Error('disk full'));
    await expect(repos.wiki.apply(p, allTicked(p, { rows: allTicked(p).rows.map((r) => (r.fieldKey === 'main_guns' ? { ...r, createLinks: ['8.8 cm KwK 43'] } : r)) }))).rejects.toThrow('disk full');
    expect(await counts()).toEqual(before);
  });

  it('creates a linked card only when asked, else adds no row', async () => {
    let p = await plan({ typeKey: 'tank' });
    let rows = allTicked(p).rows.map((r) => (r.fieldKey === 'main_guns' ? r : { ...r, createLinks: [] }));
    let card = (await repos.cards.get((await repos.wiki.apply(p, { rows, pictures: [] })).cardId))!;
    const guns = await repos.cards.list({ typeKeys: ['gun'] });
    expect(guns.map((g) => g.name)).toEqual(['8.8 cm KwK 43']);
    expect(((card.data.main_guns!.v as Row[])[0]!.gun as FieldValue).v).toBe(guns[0]!.id);

    p = await plan({ typeKey: 'tank' });
    expect(p.rows.find((r) => r.fieldKey === 'main_guns')!.links![0]!.cardId).toBe(guns[0]!.id);
    card = (await repos.cards.get((await repos.wiki.apply(p, allTicked(p, { pictures: [] }))).cardId))!;
    expect(((card.data.main_guns!.v as Row[])[0]!.gun as FieldValue).v).toBe(guns[0]!.id);
    expect((await repos.cards.list({ typeKeys: ['gun'] })).filter((g) => g.name === '8.8 cm KwK 43')).toHaveLength(1);

    await repos.cards.softDelete(guns[0]!.id);
    p = await plan({ typeKey: 'tank' });
    rows = allTicked(p).rows.map((r) => ({ ...r, createLinks: [] }));
    const res = await repos.wiki.apply(p, { rows, pictures: [] });
    expect((await repos.cards.get(res.cardId))!.data.main_guns).toBeUndefined();
    expect(res.values).toBe(p.rows.filter((r) => !r.links || r.links.some((l) => l.cardId)).length);
  });

  it('appends only rows not already in the table', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 43' });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { main_guns: { v: [{ _id: 'r1', gun: { v: gun.id } }] } } });
    const p = await plan({ cardId: card.id });
    await repos.wiki.apply(p, allTicked(p, { pictures: [] }));
    expect(((await repos.cards.get(card.id))!.data.main_guns!.v as Row[])).toHaveLength(1);
  });

  it('reports a picture it cannot download and keeps the values', async () => {
    const p = await plan({ typeKey: 'tank' });
    const missing = p.pictures.find((x) => !x.tick)!;
    const res = await repos.wiki.apply(p, allTicked(p, { pictures: [missing.file] }));
    expect(res.pictures).toEqual([{ file: missing.file, ok: false }]);
    expect((await repos.cards.get(res.cardId))!.data.combat_weight).toBeDefined();
  });

  it('imports into a card that still holds a deleted field’s value, keeping that value', async () => {
    const extra = await repos.typeEdit.addSection('tank', 'Extra');
    const field = await repos.typeEdit.addField(extra.key, { label: 'Hull number', kind: 'text', config: {} });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { [field.key]: { v: 'H-1' } } });
    await repos.typeEdit.deleteField(field.id);
    const p = await plan({ cardId: card.id });
    await repos.wiki.apply(p, allTicked(p));
    const after = (await repos.cards.get(card.id))!.data;
    expect(after.combat_weight).toBeDefined();
    expect(after[field.key]).toEqual({ v: 'H-1' });
  });

  it('re-imports from the article the import itself cited, not another one the owner cited first', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { crew: { v: 5 } } });
    const other = await repos.sources.create({ kind: 'website', title: 'Tiger I', url: 'https://en.wikipedia.org/wiki/Tiger_I' });
    await repos.cards.setCitations(card.id, { field: 'crew' }, [{ sourceId: other.id }]);
    const p = await plan({ cardId: card.id });
    await repos.wiki.apply(p, allTicked(p));
    expect(await repos.wiki.citedArticle(card.id)).toBe('https://en.wikipedia.org/wiki/Tiger_II');
  });
});
