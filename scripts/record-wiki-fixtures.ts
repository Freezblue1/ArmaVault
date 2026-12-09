/**
 * Records the Wikipedia, Wikidata and Commons responses the tests replay (Round C plan, Task 2).
 * Run once with network access: `npx jiti scripts/record-wiki-fixtures.ts`. Writes
 * tests/fixtures/wiki/<n>.<ext> and index.json (URL → file). Requests go one at a time.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WikiClient, pictureFiles, referencedIds } from '../src/core/wiki/client';
import { WebError, type WebFetcher } from '../src/core/web/fetcher';

const OUT = join(process.cwd(), 'tests', 'fixtures', 'wiki');
const UA = 'ArmoryCodex/0.6 (personal desktop app; https://github.com/Freezblue1/ArmaVault) fixture recorder';

const index: Record<string, string> = {};
let n = 0;

class RecordingFetcher implements WebFetcher {
  async getBytes(url: string): Promise<Uint8Array> {
    if (index[url]) throw new Error(`recorded twice: ${url}`);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new WebError(res.status === 404 ? 'not_found' : 'http', `${res.status} ${url}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const type = res.headers.get('content-type') ?? '';
    const ext = type.includes('json') ? 'json' : type.includes('jpeg') ? 'jpg' : type.includes('png') ? 'png' : 'bin';
    const file = `${String(++n).padStart(3, '0')}.${ext}`;
    writeFileSync(join(OUT, file), bytes);
    index[url] = file;
    await new Promise((r) => setTimeout(r, 300));
    return bytes;
  }
  async getText(url: string): Promise<string> {
    return new TextDecoder().decode(await this.getBytes(url));
  }
  async getJson<T>(url: string): Promise<T> {
    return JSON.parse(await this.getText(url)) as T;
  }
}

const ARTICLES = [
  'Tiger II', 'King Tiger', 'T-34', 'Messerschmitt Bf 109', '8.8 cm KwK 43', 'Daimler-Benz DB 605',
  'Battle of Kursk', 'Tiger (disambiguation)', 'Zimmerit', 'No such article xyz',
];

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const client = new WikiClient(new RecordingFetcher());
  const revisions: string[] = [];
  for (const q of ['Tiger II', 'King Tiger']) await client.search(q);
  const seenEntities = new Set<string>();
  for (const title of ARTICLES) {
    const a = await client.article(title);
    if (!a) {
      revisions.push(`- “${title}”: no such article (recorded as missing)`);
      continue;
    }
    revisions.push(`- “${title}” → ${a.title}, revision ${a.revid}${a.qid ? `, Wikidata ${a.qid}` : ''}`);
    if (!a.qid || seenEntities.has(a.qid)) continue;
    seenEntities.add(a.qid);
    const e = await client.entity(a.qid);
    const ids = referencedIds(e);
    if (ids.length) await client.labels(ids);
    if (a.disambiguation) continue;
    const files = pictureFiles(a, e);
    const infos = await client.images(files);
    if (a.title === 'Tiger II') {
      // The picture the import ticks by default: the first Commons file in pictureFiles order.
      const lead = files.map((f) => infos.find((i) => i.shared && i.file === f)).find(Boolean);
      if (lead) await new RecordingFetcher().getBytes(lead.url);
    }
  }
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  writeFileSync(
    join(OUT, 'README.md'),
    `# Wikipedia import fixtures

Saved responses from the English Wikipedia, Wikidata and Wikimedia Commons APIs, replayed by the
tests (\`FixtureWebFetcher\`) and by the app's fixture mode (\`ARMORY_WEB_FIXTURES\`). \`index.json\`
maps each request URL to its file. Recorded ${new Date().toISOString().slice(0, 10)} with
\`npx jiti scripts/record-wiki-fixtures.ts\`.

Licences: Wikipedia text is CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/), by
the article contributors; Wikidata data is CC0; the picture file keeps the licence and author
named in its Commons metadata (in the imageinfo response).

Articles:
${revisions.join('\n')}
`,
  );
  console.log(`recorded ${n} responses`);
}

void main();
