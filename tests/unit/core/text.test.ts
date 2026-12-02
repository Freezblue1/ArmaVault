import { describe, expect, it } from 'vitest';
import { foldText } from '../../../src/core/text';

describe('foldText', () => {
  it('lowercases non-Latin scripts and trims', () => {
    expect(foldText('  ИС-2 ')).toBe('ис-2');
  });

  it('strips diacritics', () => {
    expect(foldText('Škoda')).toBe('skoda');
    expect(foldText('Panzerkampfwagen VI Ausf. É')).toBe('panzerkampfwagen vi ausf. e');
  });

  it('folds letters that do not decompose', () => {
    expect(foldText('Łódź')).toBe('lodz');
    expect(foldText('PZL.37 Łoś')).toBe('pzl.37 los');
    expect(foldText('Straße')).toBe('strasse');
    expect(foldText('Øresund')).toBe('oresund');
  });

  it('collapses inner whitespace', () => {
    expect(foldText('Bf   109\tG-6')).toBe('bf 109 g-6');
  });
});
