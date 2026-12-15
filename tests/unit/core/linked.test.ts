import { describe, expect, it } from 'vitest';
import { annotationSvg, linkTargets, resolveLabel, type LabelContext } from '../../../src/core/annotation/linked';
import type { AnnotationShape } from '../../../src/core/annotation/shapes';
import type { CardData, CardType } from '../../../src/core/domain/types';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_UNIT_PREFS } from '../../../src/core/units/prefs';

const LABELS: Record<string, string> = { hull_upper_front: 'Hull upper front', turret_front: 'Turret front', two_plane: 'Two-plane' };
const ctx: LabelContext = {
  units: DEFAULT_UNIT_PREFS,
  choiceLabel: (_list, key) => LABELS[key] ?? key,
  cardName: (id) => (id === 'g1' ? '8.8 cm KwK 36' : '?'),
};

async function tiger(): Promise<{ type: CardType; data: CardData }> {
  const { repos } = await makeTestRepos();
  const type = await repos.cardTypes.get('tank');
  const data: CardData = {
    combat_weight: { v: 57000, approx: true },
    service_entry: { v: { y: 1942, m: 8 } },
    stabilization: { v: 'two_plane' },
    main_guns: { v: [{ _id: 'g', gun: { v: 'g1' } }] },
    armor: { v: [
      { _id: 'r1', zone: { v: 'hull_upper_front' }, thickness: { v: 0.1 }, angle: { v: 10 } },
      { _id: 'r2', zone: { v: 'turret_front' }, thickness: { v: 0.12 } },
    ] },
  };
  return { type, data };
}

describe('linked labels', () => {
  it('offers scalar fields, table cells named by their row, and computed values', async () => {
    const { type, data } = await tiger();
    const targets = linkTargets(type, data, ctx);
    expect(targets).toEqual(expect.arrayContaining([
      { path: 'combat_weight', label: 'Combat weight' },
      { path: 'armor.thickness', rowKey: 'armor:r1', label: 'Armor zones › Hull upper front › Thickness' },
      { path: 'armor.effective', rowKey: 'armor:r1', label: 'Armor zones › Hull upper front › Effective' },
      { path: 'armor.thickness', rowKey: 'armor:r2', label: 'Armor zones › Turret front › Thickness' },
      { path: 'power_to_weight', label: 'Power-to-weight' },
    ]));
    expect(targets.some((t) => t.path === 'history')).toBe(false); // rich text is not a value
  });

  it('resolves values as the card shows them, with prefix, and follows edits', async () => {
    const { type, data } = await tiger();
    const cell = { kind: 'linked', path: 'armor.thickness', rowKey: 'armor:r1' } as const;
    expect(resolveLabel(type, data, cell, ctx)).toEqual({ text: '100 mm', broken: false });
    expect(resolveLabel(type, data, { ...cell, prefix: 'UFP ' }, ctx)).toEqual({ text: 'UFP 100 mm', broken: false });
    expect(resolveLabel(type, data, { kind: 'linked', path: 'armor.effective', rowKey: 'armor:r1' }, ctx)).toEqual({ text: '101.54 mm', broken: false });
    expect(resolveLabel(type, data, { kind: 'linked', path: 'combat_weight' }, ctx).text).toBe('~57 t');
    const imperial = { ...ctx, units: { system: 'imperial' as const, overrides: {} } };
    expect(resolveLabel(type, data, { ...cell, prefix: 'UFP ' }, imperial).text).toBe('UFP 3.937008 in');
    expect(resolveLabel(type, data, { kind: 'linked', path: 'service_entry' }, ctx).text).toBe('Aug 1942');
    expect(resolveLabel(type, data, { kind: 'linked', path: 'stabilization' }, ctx).text).toBe('Two-plane');
    expect(resolveLabel(type, data, { kind: 'linked', path: 'main_guns.gun', rowKey: 'main_guns:g' }, ctx).text).toBe('8.8 cm KwK 36');
    expect(resolveLabel(type, data, { kind: 'free', text: 'Driver' }, ctx)).toEqual({ text: 'Driver', broken: false });

    const edited: CardData = { ...data, armor: { v: [{ _id: 'r1', zone: { v: 'hull_upper_front' }, thickness: { v: 0.11 } }] } };
    expect(resolveLabel(type, edited, cell, ctx).text).toBe('110 mm');
  });

  it('shows a dash, marked broken, when the value is gone', async () => {
    const { type, data } = await tiger();
    const gone = { text: '—', broken: true };
    expect(resolveLabel(type, { ...data, armor: { v: [(data.armor!.v as unknown[])[1]] } }, { kind: 'linked', path: 'armor.thickness', rowKey: 'armor:r1' }, ctx)).toEqual(gone);
    expect(resolveLabel(type, { ...data, combat_weight: { v: null, cites: [{ sourceId: 's' }] } }, { kind: 'linked', path: 'combat_weight' }, ctx)).toEqual(gone);
    expect(resolveLabel(type, data, { kind: 'linked', path: 'no_such_field' }, ctx)).toEqual(gone);
    expect(resolveLabel(type, data, { kind: 'linked', path: 'armor.effective', rowKey: 'armor:r2' }, ctx)).toEqual({ text: '—', broken: false }); // no angle yet
    expect(resolveLabel(type, data, { kind: 'linked', path: 'armor.thickness' }, ctx)).toEqual(gone); // cell without row
  });
});

describe('annotationSvg', () => {
  it('draws every shape, escapes text and shows broken labels in the alert colour', () => {
    const shapes: AnnotationShape[] = [
      { id: 'l1', type: 'label', x: 10, y: 20, text: { kind: 'free', text: 'Hatch <driver> & "gunner"' }, color: 'white', size: 'medium' },
      { id: 'l2', type: 'label', x: 30, y: 40, text: { kind: 'linked', path: 'armor.thickness', rowKey: 'armor:r9' }, color: 'olive', size: 'large' },
      { id: 'a1', type: 'arrow', from: { x: 0, y: 0 }, to: { x: 100, y: 50 }, color: 'signal', width: 4 },
      { id: 'z1', type: 'zone', rect: { x: 5, y: 5, w: 50, h: 30 }, points: null, label: { kind: 'free', text: 'UFP' }, color: 'gunmetal' },
      { id: 'z2', type: 'zone', rect: null, points: [{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 5, y: 8 }], color: 'alert' },
      { id: 'n1', type: 'number', x: 70, y: 70, n: 3, color: 'alert' },
    ];
    const svg = annotationSvg(shapes, new Map([['l2', { text: '—', broken: true }]]), 800, 600);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox="0 0 800 600"');
    expect(svg).toContain('Hatch &lt;driver&gt; &amp; &quot;gunner&quot;');
    expect(svg).toMatch(/<text[^>]*fill="#9c2f22"[^>]*>—<title>This value no longer exists on the card<\/title><\/text>/);
    expect(svg).toContain('<line');
    expect(svg).toContain('<rect');
    expect(svg).toContain('<polygon points="1,1 9,1 5,8"');
    expect(svg).toContain('>UFP<');
    expect(svg).toContain('<circle');
    expect(svg).toContain('>3<');
  });

  it('writes well-formed attributes, so the SVG loads as an image for export', () => {
    const shapes: AnnotationShape[] = [
      { id: 'a', type: 'label', x: 12, y: 34, text: { kind: 'free', text: 'Driver' }, color: 'alert', size: 'medium' },
      { id: 'b', type: 'label', x: 56, y: 78, text: { kind: 'linked', path: 'gone' }, color: 'olive', size: 'small' },
    ];
    const svg = annotationSvg(shapes, new Map([['b', { text: '—', broken: true }]]), 800, 600);
    expect(svg).toContain('<text x="12" y="34" ');
    expect(svg).toContain('<text class="broken" x="56" y="78" ');
    // Every attribute is name="value": no empty or doubled quotes.
    expect(svg).not.toMatch(/=""/);
    expect(svg.match(/"/g)!.length % 2).toBe(0);
  });
});
