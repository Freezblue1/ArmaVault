import { beforeAll, describe, expect, it } from 'vitest';
import { WikiClient } from '../../../src/core/wiki/client';
import { findTemplates, param, readEntries, stripMarkup, type Template } from '../../../src/core/wiki/wikitext';
import { FixtureWebFetcher } from '../../../src/platform/node/fixture-web';
import { WIKI_FIXTURES } from '../../helpers/test-db';

let tiger: Template;
let bf109: Template;
let kwk: Template;

beforeAll(async () => {
  const client = new WikiClient(new FixtureWebFetcher(WIKI_FIXTURES));
  tiger = findTemplates((await client.article('Tiger II'))!.wikitext, ['Infobox weapon'])[0]!;
  bf109 = findTemplates((await client.article('Messerschmitt Bf 109'))!.wikitext, ['Aircraft specs'])[0]!;
  kwk = findTemplates((await client.article('8.8 cm KwK 43'))!.wikitext, ['Infobox weapon'])[0]!;
});
const p = param;

describe('findTemplates', () => {
  it('finds spec boxes by name and keys their parameters', () => {
    expect(tiger.name).toBe('infobox weapon');
    expect(p(tiger, 'number')).toMatch(/^492/);
    expect(p(bf109, 'span m').trim()).toBe('9.925');
  });
});

describe('readEntries', () => {
  it('reads a list of converted values with their notes', () => {
    expect(readEntries(p(tiger, 'weight'))).toMatchObject([
      { value: 68.5, unit: 't', note: 'early turret' },
      { value: 69.8, unit: 't', note: 'production turret' },
    ]);
  });

  it('reads a converted range', () => {
    expect(readEntries(p(tiger, 'armour'))[0]).toMatchObject({ value: { min: 25, max: 185 }, unit: 'mm' });
  });

  it('maps wiki unit spellings to the app’s units', () => {
    expect(readEntries(p(tiger, 'engine_power'))[0]).toMatchObject({ value: 700, unit: 'hp_metric' });
  });

  it('keeps the label in front of a value as its note', () => {
    const speed = readEntries(p(tiger, 'speed'));
    expect(speed.map((r) => r.note)).toEqual(['Maximum, road', 'Sustained, road', 'Cross country']);
    expect(speed[2]).toMatchObject({ value: { min: 15, max: 20 }, unit: 'km_h' });
  });

  it('reads links and counts', () => {
    expect(readEntries(p(tiger, 'primary_armament'))[0]).toMatchObject({ links: ['8.8 cm KwK 43'], count: 1 });
    const sec = readEntries(p(tiger, 'secondary_armament'))[0]!;
    expect(sec.count).toBe(2);
    expect(sec.links).toContain('MG 34');
  });

  it('splits a text list and moves parentheses into the note', () => {
    expect(readEntries(p(tiger, 'manufacturer'))).toMatchObject([
      { value: 'Henschel & Son', note: '' },
      { value: 'Krupp', note: 'turret' },
    ]);
  });

  it('reads a bare count with an explanation', () => {
    expect(readEntries(p(tiger, 'crew'))[0]).toMatchObject({ value: 5, unit: null });
  });

  it('reads Aircraft specs numbers and their notes', () => {
    expect(readEntries(p(bf109, 'max speed kmh'))[0]).toMatchObject({ value: 530, unit: null });
    const note = readEntries(p(bf109, 'max speed note'));
    expect(note[0]!.value).toBe('at sea level');
    expect(note[1]).toMatchObject({ value: 588, unit: 'km_h', note: 'at 4000 m' });
    expect(readEntries(p(bf109, 'range km'))[0]).toMatchObject({ value: { min: 880, max: 1144 } });
  });

  it('keeps a trailing explanation with balanced brackets', () => {
    expect(readEntries(p(kwk, 'part_length'))[0]).toMatchObject({ value: 6248, unit: 'mm', note: 'bore (71 calibres)' });
    expect(readEntries(p(kwk, 'rate'))[0]).toMatchObject({ value: { min: 6, max: 10 }, unit: 'rpm' });
  });

  it('leaves an unknown unit out instead of guessing', () => {
    expect(readEntries('{{convert|860|L|impgal}}')[0]).toMatchObject({ value: 860, unit: 'L' });
    expect(readEntries('{{convert|3|furlong}}')[0]).toMatchObject({ value: '3 furlong', unit: null });
  });
});

describe('stripMarkup', () => {
  it('drops references, comments and entities', () => {
    expect(stripMarkup('Hull front 45&nbsp;mm<ref>x</ref> <!-- c -->')).toBe('Hull front 45 mm');
    expect(stripMarkup("[[Torsion bar|Torsion-bar]] ''suspension''{{efn|x}}")).toBe('Torsion-bar suspension');
    expect(stripMarkup('{{convert|25|–|185|mm|in|abbr=on}}')).toBe('25–185 mm');
  });
});
