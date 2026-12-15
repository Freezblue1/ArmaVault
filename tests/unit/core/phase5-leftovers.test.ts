import { describe, expect, it } from 'vitest';
import { resolveLabel, type LabelContext } from '../../../src/core/annotation/linked';
import { DEFAULT_UNIT_PREFS } from '../../../src/core/units/prefs';
import { makeTestRepos } from '../../helpers/test-db';
import { pngBytes } from '../../helpers/images';

const ctx: LabelContext = { units: DEFAULT_UNIT_PREFS, choiceLabel: (_l, k) => k, cardName: () => '?' };

describe('Phase 5 leftovers', () => {
  it('(2) counts a source’s uses from the same rows the Cited by list shows', async () => {
    const { repos } = await makeTestRepos();
    const s = await repos.sources.create({ kind: 'book', title: 'Panzer Tracts' });
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A', data: { combat_weight: { v: 45000 } } });
    const gone = await repos.cards.create({ typeKey: 'tank', name: 'Gone', data: { combat_weight: { v: 40000 } } });
    // Two citations of the same book on one field (different pages) are one place in the list.
    await repos.cards.setCitations(a.id, { field: 'combat_weight' }, [{ sourceId: s.id, page: '12' }, { sourceId: s.id, page: '40' }]);
    await repos.cards.setCitations(gone.id, { field: 'combat_weight' }, [{ sourceId: s.id }]);
    await repos.cards.softDelete(gone.id);
    const listed = await repos.sources.citedBy(s.id);
    expect(listed).toHaveLength(1);
    expect(await repos.sources.usage(s.id)).toBe(listed.length);
    expect((await repos.sources.list())[0]!.usage).toBe(listed.length);
  });

  it('(4) counts the pictures the owner added to sample cards', async () => {
    const { repos, db } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    const [sample] = await db.query<{ id: string }>('SELECT id FROM card WHERE is_sample = 1 LIMIT 1');
    for (const seed of [1, 2, 3]) await repos.media.add(sample!.id, { bytes: pngBytes(10, 10, { seed }) });
    const own = await repos.cards.create({ typeKey: 'tank', name: 'Mine' });
    await repos.media.add(own.id, { bytes: pngBytes(10, 10, { seed: 9 }) });
    expect(await repos.maintenance.sampleImpact()).toEqual({ cards: await repos.maintenance.countSamples(), ownPictures: 3 });
  });

  it('(6) a calculated label with empty inputs reads “—” and isn’t marked broken', async () => {
    const { repos } = await makeTestRepos();
    const type = await repos.cardTypes.get('tank');
    const data = { armor: { v: [{ _id: 'r2', zone: { v: 'turret_front' }, thickness: { v: 0.12 } }] } };
    expect(resolveLabel(type, data, { kind: 'linked', path: 'armor.effective', rowKey: 'armor:r2' }, ctx)).toEqual({ text: '—', broken: false });
  });

  it('(10) a citation save that fails leaves no new source behind', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'A', data: { armor: { v: [{ _id: 'r1', thickness: { v: 0.1 } }] } } });
    await expect(repos.sources.createAndCite(card.id, { field: 'armor', rowPath: 'nope', column: 'thickness' }, { kind: 'book', title: 'New book' },
      (id) => [{ sourceId: id }])).rejects.toThrow(/row not found/);
    expect(await repos.sources.list()).toEqual([]);

    const saved = await repos.sources.createAndCite(card.id, { field: 'armor', rowPath: 'r1', column: 'thickness' }, { kind: 'book', title: 'New book' },
      (id) => [{ sourceId: id, page: '7' }]);
    const [book] = await repos.sources.list();
    expect(book).toMatchObject({ title: 'New book', usage: 1 });
    expect((saved.data.armor!.v as { thickness: { cites: unknown } }[])[0]!.thickness.cites).toEqual([{ sourceId: book!.id, page: '7' }]);
  });

  it('(11) Undo after removing the cover keeps a cover picked since', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const a = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 1 }) });
    await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 2 }) });
    const c = await repos.media.add(card.id, { bytes: pngBytes(10, 10, { seed: 3 }) });
    const cover = async () => (await repos.media.forCard(card.id)).find((m) => m.isCover)?.id;
    expect(await cover()).toBe(a.id);

    const removed = await repos.media.remove(a.id);
    await repos.media.setCover(card.id, c.id);
    await repos.media.undoRemove(a.id, removed);
    expect((await repos.media.forCard(card.id)).map((m) => m.id)).toContain(a.id);
    expect(await cover()).toBe(c.id);

    // Nothing picked since: Undo gives the cover back.
    const again = await repos.media.remove(c.id);
    expect(await cover()).not.toBe(c.id);
    await repos.media.undoRemove(c.id, again);
    expect(await cover()).toBe(c.id);
  });
});
