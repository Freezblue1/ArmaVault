import { describe, expect, it } from 'vitest';
import { WikiClient, articleUrl, pictureFiles, referencedIds } from '../../../src/core/wiki/client';
import { FixtureWebFetcher } from '../../../src/platform/node/fixture-web';
import { WIKI_FIXTURES } from '../../helpers/test-db';

const client = () => new WikiClient(new FixtureWebFetcher(WIKI_FIXTURES));

describe('WikiClient', () => {
  it('follows a redirect to the article, with its Wikidata item', async () => {
    const a = (await client().article('King Tiger'))!;
    expect(a.title).toBe('Tiger II');
    expect(a.qid).toBe('Q151950');
    expect(a.url).toBe('https://en.wikipedia.org/wiki/Tiger_II');
    expect(a.revid).toBeGreaterThan(0);
    expect(a.wikitext).toContain('{{Infobox weapon');
    expect(a.disambiguation).toBe(false);
  });

  it('accepts a pasted article link', async () => {
    expect((await client().article('https://en.wikipedia.org/wiki/Tiger_II'))!.title).toBe('Tiger II');
    expect(articleUrl('Messerschmitt Bf 109')).toBe('https://en.wikipedia.org/wiki/Messerschmitt_Bf_109');
  });

  it('marks a disambiguation page and lists its links', async () => {
    const a = (await client().article('Tiger (disambiguation)'))!;
    expect(a.disambiguation).toBe(true);
    expect(a.links.length).toBeGreaterThan(3);
  });

  it('returns null for a missing article', async () => {
    expect(await client().article('No such article xyz')).toBeNull();
  });

  it('searches with short descriptions, best match first', async () => {
    const hits = await client().search('Tiger II');
    expect(hits[0]!.title).toBe('Tiger II');
    expect(hits[0]!.description).not.toBe('');
  });

  it('reads Wikidata claims and labels', async () => {
    const e = await client().entity('Q151950');
    expect(e.label).toBe('Tiger II');
    expect(e.claims.P729![0]!.value).toMatchObject({ time: '+1944-01-01T00:00:00Z', precision: 9 });
    const ids = referencedIds(e);
    expect(ids).toContain('Q7318');
    expect((await client().labels(ids)).get('Q7318')!.label).toBe('Nazi Germany');
  });

  it('reads picture details and tells Commons files from local ones', async () => {
    const a = (await client().article('Tiger II'))!;
    const e = await client().entity('Q151950');
    const files = pictureFiles(a, e);
    expect(files[0]).toMatch(/^Bundesarchiv Bild 101I-721-0398-21A/);
    expect(files[1]).toBe('Bovington Tiger II grey bg.jpg');
    expect(files.length).toBeLessThanOrEqual(12);
    const infos = await client().images(files);
    const lead = infos.find((i) => i.file === 'Bovington Tiger II grey bg.jpg')!;
    expect(lead.shared).toBe(true);
    expect(lead.width).toBeLessThanOrEqual(2560);
    expect(lead.url).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    expect(lead.license).not.toBe('');
  });
});
