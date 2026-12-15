import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Repositories } from '../../../src/core/repo';
import type { ImportPlan, PlanRow } from '../../../src/core/wiki/importer';
import { pngBytes } from '../../helpers/images';
import { makeTestRepos } from '../../helpers/test-db';

let repos: Repositories;
let cleanup: () => void;
beforeEach(async () => ({ repos, cleanup } = await makeTestRepos()));
afterEach(() => cleanup());

async function plan(target: { cardId: string } | { typeKey: string }, title = 'Tiger II'): Promise<ImportPlan> {
  const p = await repos.wiki.read(target, title);
  if ('error' in p) throw new Error(`unexpected ${p.error}`);
  return p;
}
const row = (p: ImportPlan, key: string): PlanRow | undefined => p.rows.find((r) => r.fieldKey === key);

describe('WikiImporter.read', () => {
  it('ticks every value for a new card', async () => {
    const p = await plan({ typeKey: 'tank' });
    expect(p.rows.length).toBeGreaterThan(10);
    expect(p.rows.every((r) => r.tick && r.status === 'empty')).toBe(true);
    expect(p.same).toBe(0);
    expect(p.name).toBe('Tiger II');
    expect(p.existingCardId).toBeNull();
    expect(row(p, 'combat_weight')!.section).not.toBe('');
  });

  it('hides values that match and unticks ones that differ', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { crew: { v: 5 }, number_built: { v: 489 } } });
    const p = await plan({ cardId: card.id });
    expect(row(p, 'crew')).toBeUndefined();
    expect(p.same).toBeGreaterThanOrEqual(1);
    expect(row(p, 'number_built')).toMatchObject({ status: 'differs', tick: false, current: { v: 489 } });
  });

  it('treats a value the owner edited after an import as differing (Review Focus 1)', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { combat_weight: { v: 72000 } } });
    expect(row(await plan({ cardId: card.id }), 'combat_weight')).toMatchObject({ status: 'differs', tick: false });
  });

  it('matches choices by label or alias and marks new ones (Review Focus 4)', async () => {
    const und = await repos.choices.addItem('manufacturers', 'Henschel und Sohn');
    const amp = await repos.choices.addItem('manufacturers', 'Henschel & Son');
    await repos.choices.merge(amp.id, und.id);
    expect(await repos.choices.find('manufacturers', 'HENSCHEL & SON')).toMatchObject({ key: und.key });
    const p = await plan({ typeKey: 'tank' });
    const m = row(p, 'manufacturers')!;
    // Wikidata's "Henschel & Sohn" is the default; the spec-box candidate holds the alias match.
    const spec = m.candidates.findIndex((c) => c.origin === 'wikipedia');
    expect(m.perCandidate[spec]!.choice!.matched).toContain(und.key);
    expect(m.perCandidate[spec]!.choice!.created).toEqual(['Krupp']);
  });

  it('matches Wikidata’s historical country names to the built-in nations', async () => {
    const n = row(await plan({ typeKey: 'tank' }), 'nations')!;
    for (const info of n.perCandidate) {
      expect(info.choice!.created).toEqual([]);
      expect(info.choice!.matched).toEqual(['de_1933']);
    }
  });

  it('refuses values for a closed list and lists them under Also', async () => {
    await repos.choices.setQuickAdd('suspension', false);
    const items = await repos.choices.items('suspension');
    expect(items.some((i) => i.label === 'Torsion bar')).toBe(false);
    const p = await plan({ typeKey: 'tank' });
    expect(row(p, 'suspension')).toBeUndefined();
    expect(p.also).toContainEqual({ label: 'Suspension', text: 'Torsion bar' });
  });

  it('links table rows to existing cards, or offers new ones unticked', async () => {
    let p = await plan({ typeKey: 'tank' });
    expect(row(p, 'main_guns')!.links![0]).toMatchObject({ title: '8.8 cm KwK 43', cardId: null, createTick: false });
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 43' });
    p = await plan({ typeKey: 'tank' });
    expect(row(p, 'main_guns')!.links![0]!.cardId).toBe(gun.id);
  });

  it('drops table rows already on the card', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 43', data: { alt_names: { v: ['8.8 cm KwK 43'] } } });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { main_guns: { v: [{ _id: 'r1', gun: { v: gun.id } }] } } });
    expect(row(await plan({ cardId: card.id }), 'main_guns')).toBeUndefined();
  });

  it('offers Commons pictures, the lead one ticked only for an empty gallery', async () => {
    let p = await plan({ typeKey: 'tank' });
    expect(p.pictures.length).toBeGreaterThan(1);
    expect(p.pictures.every((x) => x.shared)).toBe(true);
    expect(p.pictures.map((x) => x.tick)).toEqual(p.pictures.map((_, i) => i === 0));
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II' });
    await repos.media.add(card.id, { bytes: pngBytes(20, 10), nameHint: 'a.png' });
    p = await plan({ cardId: card.id });
    expect(p.pictures.some((x) => x.tick)).toBe(false);
  });

  it('reports articles it cannot import from', async () => {
    expect(await repos.wiki.read({ typeKey: 'tank' }, 'Zimmerit')).toEqual({ error: 'nothing' });
    const d = await repos.wiki.read({ typeKey: 'tank' }, 'Tiger (disambiguation)');
    expect(d).toMatchObject({ error: 'disambiguation' });
    expect((d as { links: string[] }).links.length).toBeGreaterThan(3);
    expect(await repos.wiki.read({ typeKey: 'tank' }, 'No such article xyz')).toEqual({ error: 'not_found' });
  });
});
