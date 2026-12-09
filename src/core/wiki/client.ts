import type { WebFetcher } from '../web/fetcher';

/**
 * Reads English Wikipedia, Wikidata and Commons for the import (Round C design §7.1). URLs are
 * built with parameters in alphabetical order so saved test fixtures match them exactly.
 */

export type SearchHit = { title: string; description: string; thumb: string | null };
export type Article = {
  title: string; revid: number; url: string; wikitext: string; qid: string | null; disambiguation: boolean; links: string[];
};
export type WikidataClaim = { value: unknown; rank: 'preferred' | 'normal' | 'deprecated' };
export type Entity = { id: string; label: string; claims: Record<string, WikidataClaim[]> };
export type ImageInfo = {
  file: string; url: string; width: number; height: number; shared: boolean;
  license: string; licenseUrl: string; artist: string; description: string; dateOriginal: string;
};

const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';

/** `?a=1&b=2` with keys sorted, values percent-encoded (`|` kept readable as %7C). */
function query(params: Record<string, string | number>): string {
  return Object.keys(params).sort().map((k) => `${k}=${encodeURIComponent(String(params[k]))}`).join('&');
}

export function articleUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':')}`;
}

/** "https://en.wikipedia.org/wiki/Tiger_II#History" → "Tiger II"; anything else is taken as a title. */
export function titleFrom(input: string): string {
  const m = /^https?:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i.exec(input.trim());
  if (!m) return input.trim();
  return decodeURIComponent(m[1]!).replace(/_/g, ' ');
}

/** Drops tags and decodes the few entities Commons metadata uses. */
export function plainHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

type QueryPage = {
  title: string; missing?: boolean; index?: number; description?: string; thumbnail?: { source: string };
  revisions?: { revid: number; slots: { main: { content: string } } }[];
  pageprops?: { wikibase_item?: string; disambiguation?: string };
  links?: { title: string }[];
  imagerepository?: string;
  imageinfo?: { url: string; thumburl?: string; width: number; height: number; thumbwidth?: number; thumbheight?: number; extmetadata?: Record<string, { value: string }> }[];
};

export class WikiClient {
  constructor(private readonly web: WebFetcher) {}

  /** Raw bytes of a picture (an upload.wikimedia.org URL from `images`). */
  download(url: string): Promise<Uint8Array> {
    return this.web.getBytes(url);
  }

  async search(q: string): Promise<SearchHit[]> {
    const url = `${WIKI_API}?${query({
      action: 'query', format: 'json', formatversion: 2, generator: 'search', gsrlimit: 10, gsrsearch: q, maxlag: 5,
      piprop: 'thumbnail', pithumbsize: 80, prop: 'description|pageimages',
    })}`;
    const res = await this.web.getJson<{ query?: { pages?: QueryPage[] } }>(url);
    return (res.query?.pages ?? [])
      .slice()
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((p) => ({ title: p.title, description: p.description ?? '', thumb: p.thumbnail?.source ?? null }));
  }

  async article(titleOrUrl: string): Promise<Article | null> {
    const url = `${WIKI_API}?${query({
      action: 'query', format: 'json', formatversion: 2, maxlag: 5, pllimit: 'max', plnamespace: 0,
      prop: 'revisions|pageprops|links', redirects: 1, rvprop: 'content|ids', rvslots: 'main', titles: titleFrom(titleOrUrl),
    })}`;
    const res = await this.web.getJson<{ query?: { pages?: QueryPage[] } }>(url);
    const page = res.query?.pages?.[0];
    const rev = page?.revisions?.[0];
    if (!page || page.missing || !rev) return null;
    return {
      title: page.title,
      revid: rev.revid,
      url: articleUrl(page.title),
      wikitext: rev.slots.main.content,
      qid: page.pageprops?.wikibase_item ?? null,
      disambiguation: page.pageprops?.disambiguation !== undefined,
      links: (page.links ?? []).map((l) => l.title),
    };
  }

  async entity(qid: string): Promise<Entity> {
    type Snak = { snaktype: string; datavalue?: { value: unknown } };
    type Raw = { id: string; labels?: { en?: { value: string } }; claims?: Record<string, { mainsnak: Snak; rank: WikidataClaim['rank'] }[]> };
    const res = await this.web.getJson<{ entities: Record<string, Raw> }>(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`);
    const raw = res.entities[qid] ?? Object.values(res.entities)[0]!;
    const claims: Record<string, WikidataClaim[]> = {};
    for (const [prop, list] of Object.entries(raw.claims ?? {})) {
      const values = list
        .filter((c) => c.mainsnak.snaktype === 'value' && c.mainsnak.datavalue !== undefined)
        .map((c) => ({ value: c.mainsnak.datavalue!.value, rank: c.rank }));
      if (values.length) claims[prop] = values;
    }
    return { id: raw.id, label: raw.labels?.en?.value ?? raw.id, claims };
  }

  async labels(ids: string[]): Promise<Map<string, { label: string; enwiki: string | null }>> {
    const out = new Map<string, { label: string; enwiki: string | null }>();
    const unique = [...new Set(ids)].sort();
    for (let i = 0; i < unique.length; i += 50) {
      const url = `${WIKIDATA_API}?${query({
        action: 'wbgetentities', format: 'json', ids: unique.slice(i, i + 50).join('|'), languages: 'en', maxlag: 5,
        props: 'labels|sitelinks', sitefilter: 'enwiki',
      })}`;
      type Raw = { labels?: { en?: { value: string } }; sitelinks?: { enwiki?: { title: string } } };
      const res = await this.web.getJson<{ entities?: Record<string, Raw> }>(url);
      for (const [id, e] of Object.entries(res.entities ?? {})) {
        out.set(id, { label: e.labels?.en?.value ?? id, enwiki: e.sitelinks?.enwiki?.title ?? null });
      }
    }
    return out;
  }

  /** Picture details through English Wikipedia, which tells Commons files (`shared`) from local ones. */
  async images(files: string[]): Promise<ImageInfo[]> {
    if (!files.length) return [];
    const url = `${WIKI_API}?${query({
      action: 'query', format: 'json', formatversion: 2, iiprop: 'url|size|extmetadata', iiurlwidth: 2560, maxlag: 5,
      prop: 'imageinfo', titles: files.map((f) => `File:${f}`).join('|'),
    })}`;
    const res = await this.web.getJson<{ query?: { pages?: QueryPage[]; normalized?: { from: string; to: string }[] } }>(url);
    const out: ImageInfo[] = [];
    for (const p of res.query?.pages ?? []) {
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const meta = (k: string) => plainHtml(info.extmetadata?.[k]?.value ?? '');
      const scaled = info.thumburl && (info.thumbwidth ?? 0) < info.width;
      out.push({
        file: p.title.replace(/^File:/, ''),
        url: scaled ? info.thumburl! : info.url,
        width: scaled ? info.thumbwidth! : info.width,
        height: scaled ? info.thumbheight! : info.height,
        shared: p.imagerepository === 'shared',
        license: meta('LicenseShortName'),
        licenseUrl: meta('LicenseUrl'),
        artist: meta('Artist'),
        description: meta('ImageDescription'),
        dateOriginal: meta('DateTimeOriginal'),
      });
    }
    return out;
  }
}

/** Wikidata properties whose item values the import shows by name (countries, makers, designers, engines, guns, wars, part of). */
export const LABEL_PROPS = ['P495', 'P176', 'P287', 'P516', 'P520', 'P607', 'P361'] as const;

/** Item ids the import needs labels for, sorted (so the request, and its fixture, is stable). */
export function referencedIds(entity: Entity): string[] {
  const ids = new Set<string>();
  for (const p of LABEL_PROPS) {
    for (const c of entity.claims[p] ?? []) {
      const v = c.value as { id?: string } | null;
      if (c.rank !== 'deprecated' && v && typeof v.id === 'string') ids.add(v.id);
    }
  }
  return [...ids].sort();
}

const fileName = (raw: string) => {
  const s = raw.replace(/^(?:File|Image):/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Picture candidates (design §10): the spec-box image, Wikidata's P18, then up to 10 article images, no duplicates. */
export function pictureFiles(article: Article, entity: Entity | null): string[] {
  const out: string[] = [];
  const add = (raw: string | undefined) => {
    if (!raw) return;
    const f = fileName(raw);
    if (f && /\.(jpe?g|png|webp|gif)$/i.test(f) && !out.includes(f)) out.push(f);
  };
  add(/\|\s*image\s*=\s*([^|\n}<]+)/.exec(article.wikitext)?.[1]);
  const p18 = entity?.claims.P18?.find((c) => c.rank !== 'deprecated')?.value;
  if (typeof p18 === 'string') add(p18);
  const lead = out.length;
  for (const m of article.wikitext.matchAll(/\[\[(?:File|Image):([^|\]]+)/gi)) {
    if (out.length >= lead + 10) break;
    add(m[1]);
  }
  return out;
}
