import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';

async function book(repos: Repositories, title = 'Panzer Tracts 5-4', author: string | null = 'Thomas Jentz') {
  return repos.sources.create({ kind: 'book', title, author, year: 2003 });
}

describe('sources', () => {
  it('creates, updates and searches by title or author, ignoring case and accents', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    expect(s).toMatchObject({ kind: 'book', title: 'Panzer Tracts 5-4', author: 'Thomas Jentz', publisher: null, year: 2003, url: null, notes: null, deleted: false });
    await repos.sources.create({ kind: 'website', title: 'Char Renault R35', author: 'Société Française', url: 'https://example.org' });
    await repos.sources.create({ kind: 'video', title: 'Tank Chats #1' });

    expect((await repos.sources.list('PANZER')).map((x) => x.title)).toEqual(['Panzer Tracts 5-4']);
    expect((await repos.sources.list('societe')).map((x) => x.title)).toEqual(['Char Renault R35']);
    expect((await repos.sources.list('jentz')).map((x) => x.title)).toEqual(['Panzer Tracts 5-4']);
    expect((await repos.sources.list()).map((x) => x.title)).toEqual(['Char Renault R35', 'Panzer Tracts 5-4', 'Tank Chats #1']);
    expect((await repos.sources.list())[0]!.usage).toBe(0);

    const u = await repos.sources.update(s.id, { title: '  Panzer Tracts 5-4 (Panther)  ', year: null, notes: 'Revised' });
    expect(u).toMatchObject({ title: 'Panzer Tracts 5-4 (Panther)', year: null, notes: 'Revised', author: 'Thomas Jentz' });
    await expect(repos.sources.update(s.id, { title: '  ' })).rejects.toThrow(/title/i);
    await expect(repos.sources.create({ kind: 'book', title: '' })).rejects.toThrow(/title/i);
    await expect(repos.sources.create({ kind: 'scroll' as never, title: 'X' })).rejects.toThrow(/kind/i);
  });

  it('remove soft-deletes: hidden from the list, still readable, restorable', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    await repos.sources.remove(s.id);
    expect(await repos.sources.list()).toEqual([]);
    expect(await repos.sources.get(s.id)).toMatchObject({ id: s.id, deleted: true });
    await repos.sources.restore(s.id);
    expect(await repos.sources.get(s.id)).toMatchObject({ deleted: false });
    expect(await repos.sources.get('nope')).toBeNull();
  });
});

describe('citations on cards', () => {
  it('editing a cited value keeps its citations; clearing keeps them with an empty value', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { combat_weight: { v: 44.8 } } });
    await repos.cards.setCitations(card.id, { field: 'combat_weight' }, [{ sourceId: s.id, page: '12' }]);

    let c = await repos.cards.setField(card.id, 'combat_weight', { v: 45.5 });
    expect(c.data.combat_weight).toEqual({ v: 45.5, cites: [{ sourceId: s.id, page: '12' }] });

    c = await repos.cards.setField(card.id, 'combat_weight', undefined);
    expect(c.data.combat_weight).toEqual({ v: null, cites: [{ sourceId: s.id, page: '12' }] });
    expect(await repos.sources.usage(s.id)).toBe(1);

    c = await repos.cards.setCitations(card.id, { field: 'combat_weight' }, []);
    expect(c.data.combat_weight).toBeUndefined();
    expect(await repos.sources.usage(s.id)).toBe(0);
  });

  it('an empty field can be cited, and a computed one cannot', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const c = await repos.cards.setCitations(card.id, { field: 'combat_weight' }, [{ sourceId: s.id, note: 'not given' }]);
    expect(c.data.combat_weight).toEqual({ v: null, cites: [{ sourceId: s.id, note: 'not given' }] });
    await expect(repos.cards.setCitations(card.id, { field: 'power_to_weight' }, [{ sourceId: s.id }])).rejects.toThrow(/computed/);
    await expect(repos.cards.setCitations(card.id, { field: 'nope' }, [{ sourceId: s.id }])).rejects.toThrow(/unknown/);
  });

  it('dates: an empty date can be cited, and clearing a cited date or date cell keeps the citation', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { operators: { v: [{ _id: 'o1', from: { v: { y: 1943 } } }] } } });
    let c = await repos.cards.setCitations(card.id, { field: 'service_entry' }, [{ sourceId: s.id }]);
    expect(c.data.service_entry).toEqual({ v: null, cites: [{ sourceId: s.id }] });
    c = await repos.cards.setField(card.id, 'service_entry', { v: { y: 1943, m: 1 } });
    expect(c.data.service_entry).toEqual({ v: { y: 1943, m: 1 }, cites: [{ sourceId: s.id }] });
    c = await repos.cards.setField(card.id, 'service_entry', undefined);
    expect(c.data.service_entry).toEqual({ v: null, cites: [{ sourceId: s.id }] });

    await repos.cards.setCitations(card.id, { field: 'operators', rowPath: 'o1', column: 'from' }, [{ sourceId: s.id, page: '7' }]);
    c = await repos.cards.setField(card.id, 'operators', { v: [{ _id: 'o1' }] });
    expect(c.data.operators!.v).toEqual([{ _id: 'o1', from: { v: null, cites: [{ sourceId: s.id, page: '7' }] } }]);
    expect(await repos.sources.usage(s.id)).toBe(2);
  });

  it('a cited armor cell keeps its citation through edits and loses it when the row goes', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { armor: { v: [{ _id: 'r1', thickness: { v: 80 } }, { _id: 'r2', thickness: { v: 40 } }] } } });
    await repos.cards.setCitations(card.id, { field: 'armor', rowPath: 'r1', column: 'thickness' }, [{ sourceId: s.id }]);
    await expect(repos.cards.setCitations(card.id, { field: 'armor', rowPath: 'r1', column: 'effective' }, [{ sourceId: s.id }])).rejects.toThrow(/computed/);
    await expect(repos.cards.setCitations(card.id, { field: 'armor', rowPath: 'zz', column: 'thickness' }, [{ sourceId: s.id }])).rejects.toThrow(/row/i);

    let c = await repos.cards.setField(card.id, 'armor', { v: [{ _id: 'r1', thickness: { v: 85 } }, { _id: 'r2', thickness: { v: 40 } }] });
    expect(c.data.armor!.v).toEqual([{ _id: 'r1', thickness: { v: 85, cites: [{ sourceId: s.id }] } }, { _id: 'r2', thickness: { v: 40 } }]);
    expect(await repos.sources.citedBy(s.id)).toEqual([
      { cardId: card.id, cardName: 'Panther', path: 'armor.thickness', rowKey: 'armor:r1', label: 'Armor zones › Thickness', location: 'field' },
    ]);

    c = await repos.cards.setField(card.id, 'armor', { v: [{ _id: 'r2', thickness: { v: 40 } }] });
    expect(c.data.armor!.v).toEqual([{ _id: 'r2', thickness: { v: 40 } }]);
    expect(await repos.sources.usage(s.id)).toBe(0);
  });

  it('a nested penetration cell citation round-trips with its row path', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    const gun = await repos.cards.create({ typeKey: 'gun', name: '7.5 cm KwK 42', data: {
      ammunition: { v: [{ _id: 'a1', name: { v: 'PzGr 39/42' }, penetration: { v: [{ _id: 'p1', distance: { v: 100 }, penetration: { v: 138 } }] } }] },
    } });
    const c = await repos.cards.setCitations(gun.id, { field: 'ammunition', rowPath: 'a1/penetration:p1', column: 'penetration' }, [{ sourceId: s.id, page: '88' }]);
    const ammo = c.data.ammunition!.v as { penetration: { v: { penetration: unknown }[] } }[];
    expect(ammo[0]!.penetration.v[0]!.penetration).toEqual({ v: 138, cites: [{ sourceId: s.id, page: '88' }] });
    expect(await repos.sources.citedBy(s.id)).toEqual([{
      cardId: gun.id, cardName: '7.5 cm KwK 42', path: 'ammunition.penetration.penetration', rowKey: 'ammunition:a1/penetration:p1',
      label: 'Ammunition › Penetration › Penetration', location: 'field',
    }]);
  });

  it('citedBy lists field and text citations on live cards only', async () => {
    const { repos } = await makeTestRepos();
    const s = await book(repos);
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { history: { v: { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Henschel won', marks: [{ type: 'citation', attrs: { sourceId: s.id, page: '3' } }] },
    ] }] } } } });
    await repos.cards.setCitations(a.id, { field: 'combat_weight' }, [{ sourceId: s.id }]);

    expect(await repos.sources.citedBy(s.id)).toEqual([
      { cardId: a.id, cardName: 'Panther', path: 'combat_weight', rowKey: null, label: 'Combat weight', location: 'field' },
      { cardId: b.id, cardName: 'Tiger I', path: 'history', rowKey: null, label: 'Identity and history notes', location: 'text' },
    ]);
    expect(await repos.sources.usage(s.id)).toBe(2);
    expect((await repos.sources.list())[0]!.usage).toBe(2);

    await repos.cards.softDelete(b.id);
    expect((await repos.sources.citedBy(s.id)).map((x) => x.cardName)).toEqual(['Panther']);
    expect(await repos.sources.usage(s.id)).toBe(1);
    await repos.cards.restore(b.id);
    expect(await repos.sources.usage(s.id)).toBe(2);

    // The index is derived: a full rebuild gives the same answer.
    await repos.maintenance.rebuildIndex();
    expect(await repos.sources.usage(s.id)).toBe(2);
  });

  it('deleting samples removes sample sources and media rows without foreign-key errors', async () => {
    const { db, repos } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    const [sample] = await repos.cards.list({ nameQuery: 'Panther Ausf. A' });
    const mine = await repos.cards.create({ typeKey: 'tank', name: 'My tank' });
    const now = '2026-01-01T00:00:00.000Z';
    await db.execute(`INSERT INTO source (id, kind, title, fold, created_at, updated_at, is_sample) VALUES ('src-s', 'book', 'Sample book', 'sample book', ?, ?, 1)`, [now, now]);
    await db.execute(`INSERT INTO media (id, sha256, ext, mime, width, height, bytes, has_alpha, created_at, updated_at) VALUES ('m1', 'abc', 'jpg', 'image/jpeg', 10, 10, 100, 0, ?, ?)`, [now, now]);
    await db.execute(`INSERT INTO card_media (id, card_id, media_id, sort, created_at, updated_at) VALUES ('cm1', ?, 'm1', 1, ?, ?)`, [sample!.id, now, now]);
    await db.execute(`INSERT INTO annotation (id, card_media_id, shapes, created_at, updated_at) VALUES ('an1', 'cm1', '[]', ?, ?)`, [now, now]);
    await db.execute(`INSERT INTO card_media (id, card_id, media_id, source_id, sort, created_at, updated_at) VALUES ('cm2', ?, 'm1', 'src-s', 1, ?, ?)`, [mine.id, now, now]);
    await repos.cards.setCitations(sample!.id, { field: 'combat_weight' }, [{ sourceId: 'src-s' }]);

    await repos.maintenance.deleteSamples();
    expect(await repos.sources.get('src-s')).toBeNull();
    expect(await db.query('SELECT id FROM card_media')).toEqual([{ id: 'cm2' }]);
    expect(await db.query('SELECT source_id FROM card_media')).toEqual([{ source_id: null }]);
    expect(await db.query('SELECT id FROM annotation')).toEqual([]);
    expect(await db.query('SELECT * FROM citation_index')).toEqual([]);
  });
});
