import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FixtureWebFetcher } from '../../../src/platform/node/fixture-web';
import { NO_WEB, WebError } from '../../../src/core/web/fetcher';

function fixtures() {
  const dir = mkdtempSync(join(tmpdir(), 'armory-web-'));
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ 'https://en.wikipedia.org/a': 'a.json' }));
  writeFileSync(join(dir, 'a.json'), '{"ok":1}');
  return new FixtureWebFetcher(dir);
}

describe('fixture web fetcher', () => {
  it('answers mapped URLs as JSON, text or bytes', async () => {
    const web = fixtures();
    expect(await web.getJson('https://en.wikipedia.org/a')).toEqual({ ok: 1 });
    expect(await web.getText('https://en.wikipedia.org/a')).toBe('{"ok":1}');
    expect(new TextDecoder().decode(await web.getBytes('https://en.wikipedia.org/a'))).toBe('{"ok":1}');
  });

  it('treats an unknown URL as being offline', async () => {
    const err = await fixtures().getJson('https://en.wikipedia.org/b').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WebError);
    expect((err as WebError).kind).toBe('offline');
  });

  it('NO_WEB is always offline', async () => {
    await expect(NO_WEB.getText('https://en.wikipedia.org/a')).rejects.toMatchObject({ kind: 'offline' });
  });
});
