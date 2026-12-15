import type { SqlDriver } from '../db/driver';
import type { CardData, CardType, ChoiceConfig, ColumnDef, FieldDef, FieldValue, FuzzyDate, NumberConfig, ReferenceConfig, Row, RowsConfig, TextConfig } from '../domain/types';
import type { Clock, IdGen } from '../ids';
import type { Repositories } from '../repo';
import { foldText } from '../text';
import { nationKeyFor } from './nations';
import { collectCandidates, fieldQuantities, type AlsoLine, type Candidate, type Labels, type RowCandidate } from './candidates';
import { articleUrl, pictureFiles, referencedIds, type Article, type Entity, type ImageInfo, type SearchHit, type WikiClient } from './client';
import { parseDate } from './mapping';
import { findTemplates, param, stripMarkup } from './wikitext';

/**
 * The Wikipedia import (Round C design §11.2): `read` builds the whole plan before the review
 * screen opens, so the screen is pure UI; `apply` (Task 6) writes the ticked values.
 */

export type Target = { cardId: string } | { typeKey: string };
export type ChoiceInfo = { matched: string[]; created: string[]; refused: string[] };
export type LinkInfo = { title: string; text: string; cardId: string | null; createTick: false };
export type PlanRow = {
  fieldKey: string; label: string; section: string;
  current: FieldValue | undefined;
  candidates: Candidate[]; pick: number;
  status: 'empty' | 'differs';
  tick: boolean;
  /** Choice matches or table links of the picked candidate. */
  choice?: ChoiceInfo;
  links?: LinkInfo[];
  /** The same, for every candidate, so the review screen can switch the pick. */
  perCandidate: { choice?: ChoiceInfo; links?: LinkInfo[] }[];
};
export type PictureCandidate = ImageInfo & { caption: string; tick: boolean };
export type ImportPlan = {
  target: Target; typeKey: string; article: Article; entity: Entity | null;
  rows: PlanRow[]; same: number; also: AlsoLine[]; pictures: PictureCandidate[];
  existingCardId: string | null;
  name: string;
};
export type ReadError = { error: 'not_found' | 'nothing' | 'disambiguation'; links?: string[] };
export type Choices = {
  name?: string;
  rows: { fieldKey: string; tick: boolean; pick: number; createLinks?: string[] }[];
  pictures: string[];
};
export type PictureState = 'start' | 'done' | 'failed';
export type ApplyResult = { cardId: string; values: number; pictures: { file: string; ok: boolean }[] };

const wikidataUrl = (qid: string) => `https://www.wikidata.org/wiki/${qid}`;

type Repos = Pick<Repositories, 'cards' | 'cardTypes' | 'choices' | 'sources' | 'media'>;

const isEmpty = (fv: FieldValue | undefined) =>
  !fv || fv.v === null || fv.v === undefined || fv.v === '' || (Array.isArray(fv.v) && fv.v.length === 0);

const sameNumber = (a: number, b: number) => Math.abs(a - b) <= 0.005 * Math.max(Math.abs(a), Math.abs(b));
const sameDate = (a: FuzzyDate, b: FuzzyDate) =>
  a.y === b.y && (a.m === undefined || b.m === undefined || a.m === b.m) && (a.d === undefined || b.d === undefined || a.d === b.d);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]);
const sameSet = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x) => b.includes(x));

/** The reference column a table's links fill (gun, engine, conflict). */
export function linkColumn(def: ColumnDef): ColumnDef | null {
  if (def.kind !== 'rows') return null;
  return (def.config as RowsConfig).columns.find((c) => c.kind === 'reference') ?? null;
}

export class WikiImporter {
  constructor(
    private readonly db: SqlDriver,
    private readonly repos: () => Repos,
    readonly client: WikiClient,
    protected readonly ids: IdGen,
    protected readonly clock: Clock,
  ) {}

  search(q: string): Promise<SearchHit[]> {
    return this.client.search(q);
  }

  /**
   * The URL of a Wikipedia article this card already cites (to offer re-import from it): a source an
   * import made ("… — Wikipedia") first, then the one cited on most values, then the oldest.
   */
  async citedArticle(cardId: string): Promise<string | null> {
    const [row] = await this.db.query<{ url: string }>(
      `SELECT s.url FROM source s
        WHERE s.deleted_at IS NULL AND s.url LIKE 'https://en.wikipedia.org/wiki/%'
          AND (s.id IN (SELECT source_id FROM citation_index WHERE card_id = ?)
               OR s.id IN (SELECT source_id FROM card_media WHERE card_id = ? AND deleted_at IS NULL))
        ORDER BY (s.publisher = 'Wikipedia' AND s.title LIKE '% — Wikipedia') DESC,
                 (SELECT COUNT(*) FROM citation_index ci WHERE ci.card_id = ? AND ci.source_id = s.id) DESC,
                 s.created_at
        LIMIT 1`,
      [cardId, cardId, cardId],
    );
    return row?.url ?? null;
  }

  /** Live cards citing a URL (in a value or as a picture's source). */
  protected async cardsCiting(url: string): Promise<string[]> {
    const rows = await this.db.query<{ card_id: string }>(
      `SELECT DISTINCT u.card_id FROM (
         SELECT ci.card_id, ci.source_id FROM citation_index ci
         UNION ALL SELECT m.card_id, m.source_id FROM card_media m WHERE m.deleted_at IS NULL
       ) u JOIN source s ON s.id = u.source_id AND s.deleted_at IS NULL AND s.url = ?
           JOIN card c ON c.id = u.card_id AND c.deleted_at IS NULL
       ORDER BY c.created_at`,
      [url],
    );
    return rows.map((r) => r.card_id);
  }

  async read(target: Target, titleOrUrl: string): Promise<ImportPlan | ReadError> {
    const repos = this.repos();
    const article = await this.client.article(titleOrUrl);
    if (!article) return { error: 'not_found' };
    if (article.disambiguation) return { error: 'disambiguation', links: article.links };
    const entity = article.qid ? await this.client.entity(article.qid) : null;
    const labels: Labels = entity ? await this.client.labels(referencedIds(entity)) : new Map<string, { label: string; enwiki: string | null }>();

    const card = 'cardId' in target ? await repos.cards.get(target.cardId) : null;
    if ('cardId' in target && !card) throw new Error('This card no longer exists');
    const type = await repos.cardTypes.get(card ? card.typeKey : (target as { typeKey: string }).typeKey);
    const fields = type.groups.flatMap((g) => g.fields.filter((f) => !f.hidden && f.kind !== 'computed').map((f) => ({ f, section: g.label })));
    const quantities = new Map(fields.flatMap((x) => (x.f.kind === 'number' ? [[x.f.key, fieldQuantities(x.f.config as NumberConfig)] as const] : [])));
    const { found, also } = collectCandidates(article, entity, labels, new Set(fields.map((x) => x.f.key)), quantities);
    if (!found.length) return { error: 'nothing' };

    const rows: PlanRow[] = [];
    let same = 0;
    for (const { f, section } of fields) {
      const hit = found.find((x) => x.fieldKey === f.key);
      if (!hit) continue;
      const current = card?.data[f.key];
      const perCandidate = await Promise.all(hit.candidates.map((c) => this.resolve(type, f, c, current)));
      const pick = hit.defaultIndex;
      const chosen = perCandidate[pick]!;
      if (chosen.choice && !chosen.choice.matched.length && !chosen.choice.created.length) {
        also.push({ label: f.label, text: chosen.choice.refused.join(', ') });
        continue;
      }
      if (chosen.links && !chosen.links.length) {
        if (!isEmpty(current)) same++;
        continue;
      }
      if (isEmpty(current)) {
        rows.push(this.row(f, section, current, hit.candidates, pick, 'empty', perCandidate));
      } else if (this.matches(f, hit.candidates[pick]!, current!, chosen)) {
        same++;
      } else {
        rows.push(this.row(f, section, current, hit.candidates, pick, 'differs', perCandidate));
      }
    }

    const existing = (await this.cardsCiting(article.url)).filter((id) => id !== card?.id);
    const gallery = card ? await repos.media.forCard(card.id) : [];
    return {
      target, typeKey: type.key, article, entity, rows, same, also,
      pictures: await this.pictures(article, entity, gallery.length === 0),
      existingCardId: existing[0] ?? null,
      name: article.title,
    };
  }

  /**
   * Writes the ticked values, new choice items, new linked cards and the sources in one
   * transaction (design §9.2), then downloads the ticked pictures one at a time.
   */
  async apply(plan: ImportPlan, choices: Choices, onPicture?: (file: string, state: PictureState) => void): Promise<ApplyResult> {
    const repos = this.repos();
    const at = this.clock();
    const picked = choices.rows.flatMap((c) => {
      const row = plan.rows.find((r) => r.fieldKey === c.fieldKey);
      const cand = row?.candidates[c.pick];
      return c.tick && row && cand ? [{ row, cand, pick: c.pick, createLinks: c.createLinks ?? [] }] : [];
    });
    const needs = (o: 'wikipedia' | 'wikidata') => picked.some((p) => p.cand.origin === o);

    const { cardId, values } = await this.db.transaction(async (tx) => {
      const source = async (url: string, title: string, publisher: string) =>
        (await repos.sources.findByUrl(url, tx)) ??
        (await repos.sources.create({ kind: 'website', title, url, publisher, notes: `Accessed ${at.slice(0, 10)}` }, tx));
      const wp = needs('wikipedia') || choices.pictures.length
        ? await source(plan.article.url, `${plan.article.title} — Wikipedia`, 'Wikipedia') : null;
      const wd = needs('wikidata') && plan.entity
        ? await source(wikidataUrl(plan.entity.id), `${plan.entity.label} (${plan.entity.id}) — Wikidata`, 'Wikidata') : null;
      const mark = (origin: 'wikipedia' | 'wikidata'): Omit<FieldValue, 'v'> => {
        const src = origin === 'wikipedia' ? wp : wd;
        return {
          imported: { from: origin, ref: origin === 'wikipedia' ? `${plan.article.title}@${plan.article.revid}` : plan.entity!.id, at },
          ...(src ? { cites: [{ sourceId: src.id }] } : {}),
        };
      };

      let card;
      if ('cardId' in plan.target) {
        const [row] = await tx.query<{ id: string; type_key: string; data: string }>(
          'SELECT c.id, t.key AS type_key, c.data FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE c.id = ? AND c.deleted_at IS NULL',
          [plan.target.cardId],
        );
        if (!row) throw new Error('This card no longer exists');
        card = { id: row.id, typeKey: row.type_key, data: JSON.parse(row.data) as CardData };
      } else {
        const c = await repos.cards.create({ typeKey: plan.target.typeKey, name: choices.name?.trim() || plan.name }, tx);
        card = { id: c.id, typeKey: c.typeKey, data: c.data };
      }
      const type = await repos.cardTypes.get(card.typeKey, tx);
      const data: CardData = { ...card.data };
      let values = 0;
      for (const p of picked) {
        const f = type.groups.flatMap((g) => g.fields).find((x) => x.key === p.row.fieldKey);
        if (!f) continue;
        const v = await this.valueFor(tx, type, f, p.cand, p.row.perCandidate[p.pick]!, p.createLinks, data[f.key], mark(p.cand.origin));
        if (v === undefined) continue;
        data[f.key] = v;
        values++;
      }
      await repos.cards.replaceData(card.id, data, tx);
      return { cardId: card.id, values };
    });

    const pictures = await this.retryPictures(plan, cardId, choices.pictures, onPicture);
    return { cardId, values, pictures };
  }

  /** Downloads pictures into the card's gallery, one at a time; a failure is reported and skipped. */
  async retryPictures(plan: ImportPlan, cardId: string, files: string[], onPicture?: (file: string, state: PictureState) => void): Promise<ApplyResult['pictures']> {
    const repos = this.repos();
    const out: ApplyResult['pictures'] = [];
    if (!files.length) return out;
    const sourceId = (await repos.sources.findByUrl(plan.article.url))?.id ?? null;
    for (const file of files) {
      const info = plan.pictures.find((p) => p.file === file);
      onPicture?.(file, 'start');
      try {
        if (!info) throw new Error(`Unknown picture ${file}`);
        const bytes = await this.client.download(info.url);
        const img = await repos.media.add(cardId, { bytes, nameHint: file });
        const date = cleanDate(info.dateOriginal);
        await repos.media.update(img.id, {
          caption: info.caption || null,
          credit: info.artist ? `${info.artist} via Wikimedia Commons` : 'Wikimedia Commons',
          license: info.license || null,
          licenseUrl: info.licenseUrl || null,
          date,
          sourceId,
        });
        out.push({ file, ok: true });
        onPicture?.(file, 'done');
      } catch (e) {
        if (e instanceof Error && 'code' in e && (e as { code: string }).code === 'duplicate') {
          out.push({ file, ok: true });
          onPicture?.(file, 'done');
          continue;
        }
        out.push({ file, ok: false });
        onPicture?.(file, 'failed');
      }
    }
    return out;
  }

  /** The stored value for one picked candidate; rows are appended to the table already there. */
  private async valueFor(
    tx: SqlDriver, type: CardType, f: FieldDef, c: Candidate, info: PlanRow['perCandidate'][number], createLinks: string[],
    current: FieldValue | undefined, mark: Omit<FieldValue, 'v'>,
  ): Promise<FieldValue | undefined> {
    const repos = this.repos();
    switch (c.kind) {
      case 'number':
        return { v: c.si, ...mark };
      case 'date':
        return { v: c.date, ...mark };
      case 'text':
        return { v: (f.config as TextConfig).multi ? [c.text] : c.text, ...mark };
      case 'labels': {
        if (f.kind !== 'choice') return undefined;
        const listKey = repos.choices.listKeyFor(f, type.key);
        const open = await repos.choices.allowsQuickAdd(listKey, tx);
        const keys: string[] = [];
        for (const label of (f.config as ChoiceConfig).multi ? c.labels : c.labels.slice(0, 1)) {
          const item = (await this.findItem(listKey, label, tx)) ?? (open ? await repos.choices.addItem(listKey, label, tx) : null);
          if (item && !keys.includes(item.key)) keys.push(item.key);
        }
        if (!keys.length) return undefined;
        return { v: (f.config as ChoiceConfig).multi ? keys : keys[0], ...mark };
      }
      case 'rows': {
        const col = linkColumn(f);
        if (!col || !info.links?.length) return undefined;
        const cols = (f.config as RowsConfig).columns;
        const existing = Array.isArray(current?.v) ? (current.v as Row[]) : [];
        const added: Row[] = [];
        for (const link of info.links) {
          const cand = c.rows.find((r) => r.link && foldText(r.link.title) === foldText(link.title));
          let cardId = link.cardId;
          if (!cardId && createLinks.some((t) => foldText(t) === foldText(link.title))) {
            const target = (col.config as ReferenceConfig).targetTypes[0];
            if (target) cardId = (await repos.cards.create({ typeKey: target, name: link.text || link.title }, tx)).id;
          }
          // A row needs its card: without one it would be offered again on every re-import.
          if (!cardId) continue;
          const row: Row = { _id: this.ids(), [col.key]: { v: (col.config as ReferenceConfig).multi ? [cardId] : cardId, ...mark } };
          if (cand?.count !== undefined && cols.some((x) => x.key === 'count' && x.kind === 'number')) row.count = { v: cand.count, ...mark };
          for (const [k, n] of Object.entries(cand?.numbers ?? {})) {
            if (cols.some((x) => x.key === k && x.kind === 'number')) row[k] = { v: n, ...mark };
          }
          added.push(row);
        }
        if (!added.length) return undefined;
        return { ...(current ?? {}), v: [...existing, ...added] };
      }
    }
  }

  private row(
    f: FieldDef, section: string, current: FieldValue | undefined, candidates: Candidate[], pick: number,
    status: 'empty' | 'differs', perCandidate: PlanRow['perCandidate'],
  ): PlanRow {
    const chosen = perCandidate[pick]!;
    return {
      fieldKey: f.key, label: f.label, section, current, candidates, pick, status, tick: status === 'empty', perCandidate,
      ...(chosen.choice ? { choice: chosen.choice } : {}),
      ...(chosen.links ? { links: chosen.links } : {}),
    };
  }

  /** An item by label or alias; for Nations also by a historical country name ("Nazi Germany" → Germany (1933–45)). */
  private async findItem(listKey: string, label: string, db: SqlDriver = this.db) {
    const choices = this.repos().choices;
    const found = await choices.find(listKey, label, db);
    if (found || listKey !== 'nations') return found;
    const key = nationKeyFor(label);
    return key ? ((await choices.items(listKey, db)).find((i) => i.key === key) ?? null) : null;
  }

  /** Choice matches and link targets for one candidate; links already in the table are dropped. */
  private async resolve(type: CardType, f: FieldDef, c: Candidate, current: FieldValue | undefined): Promise<PlanRow['perCandidate'][number]> {
    const repos = this.repos();
    if (c.kind === 'labels' && f.kind === 'choice') {
      const listKey = repos.choices.listKeyFor(f, type.key);
      const open = await repos.choices.allowsQuickAdd(listKey);
      const info: ChoiceInfo = { matched: [], created: [], refused: [] };
      const wanted = (f.config as ChoiceConfig).multi ? c.labels : c.labels.slice(0, 1);
      for (const label of wanted) {
        const item = await this.findItem(listKey, label);
        if (item) {
          if (!info.matched.includes(item.key)) info.matched.push(item.key);
        } else if (open) {
          if (!info.created.some((x) => foldText(x) === foldText(label))) info.created.push(label);
        } else {
          info.refused.push(label);
        }
      }
      return { choice: info };
    }
    if (c.kind === 'rows') {
      const col = linkColumn(f);
      if (!col) return { links: [] };
      const have = asArray(current?.v).flatMap((r) => {
        const cell = (r as Record<string, unknown>)[col.key] as FieldValue | undefined;
        return asArray(cell?.v) as string[];
      });
      const links: LinkInfo[] = [];
      for (const r of c.rows) {
        if (!r.link) continue;
        const cardId = await this.matchCard(r.link, (col.config as ReferenceConfig).targetTypes);
        if (cardId && have.includes(cardId)) continue;
        if (links.some((l) => (cardId && l.cardId === cardId) || foldText(l.title) === foldText(r.link!.title))) continue;
        links.push({ title: r.link.title, text: r.link.text, cardId, createTick: false });
      }
      return { links };
    }
    return {};
  }

  /** A live card of the target types named like the link (name or alternate names) or citing its article. */
  async matchCard(link: { title: string; text: string }, typeKeys: string[]): Promise<string | null> {
    if (!typeKeys.length) return null;
    const want = new Set([foldText(link.title), foldText(link.text)]);
    const cards = await this.db.query<{ id: string; name: string; data: string }>(
      `SELECT c.id, c.name, c.data FROM card c JOIN card_type t ON t.id = c.card_type_id
        WHERE c.deleted_at IS NULL AND t.key IN (${typeKeys.map(() => '?').join(', ')}) ORDER BY c.created_at`,
      typeKeys,
    );
    for (const c of cards) {
      if (want.has(foldText(c.name))) return c.id;
      const alt = (JSON.parse(c.data) as Record<string, FieldValue | undefined>).alt_names?.v;
      if (asArray(alt).some((a) => typeof a === 'string' && want.has(foldText(a)))) return c.id;
    }
    const citing = new Set(await this.cardsCiting(articleUrl(link.title)));
    return cards.find((c) => citing.has(c.id))?.id ?? null;
  }

  private matches(f: FieldDef, c: Candidate, current: FieldValue, info: PlanRow['perCandidate'][number]): boolean {
    const v = current.v;
    switch (c.kind) {
      case 'number':
        return typeof v === 'number' && sameNumber(v, c.si);
      case 'date':
        return typeof v === 'object' && v !== null && typeof (v as FuzzyDate).y === 'number' && sameDate(v as FuzzyDate, c.date);
      case 'text':
        return foldText(asArray(v).join('; ')) === foldText(c.text);
      case 'labels':
        return !!info.choice && !info.choice.created.length && sameSet(asArray(v), info.choice.matched);
      case 'rows':
        return f.kind === 'rows' && !info.links?.length;
    }
  }

  private async pictures(article: Article, entity: Entity | null, galleryEmpty: boolean): Promise<PictureCandidate[]> {
    const files = pictureFiles(article, entity);
    const infos = (await this.client.images(files)).filter((i) => i.shared);
    const order = (i: ImageInfo) => files.findIndex((f) => foldText(f) === foldText(i.file));
    infos.sort((a, b) => order(a) - order(b));
    const box = findTemplates(article.wikitext, ['Infobox weapon', 'Infobox aircraft', 'Infobox aircraft begin', 'Infobox aero engine', 'Infobox military conflict'])[0];
    return infos.map((info, i) => ({
      ...info,
      caption: (i === 0 && box ? stripMarkup(param(box, 'caption')) : inlineCaption(article.wikitext, info.file)) || info.description,
      tick: galleryEmpty && i === 0,
    }));
  }
}

/** A Commons "DateTimeOriginal" read as a fuzzy date only when it's a plain date ("1944", "4 November 2004"). */
function cleanDate(text: string): FuzzyDate | null {
  const t = text.trim();
  if (!t || !/^(c\.\s*)?(\d{1,2}\s+\w+\s+\d{4}|\w+\s+\d{4}|\d{4}(-\d\d(-\d\d)?)?)(\s+\d\d:\d\d(:\d\d)?)?$/.test(t)) return null;
  const iso = /^(\d{4})(?:-(\d\d)(?:-(\d\d))?)?/.exec(t);
  if (iso) return { y: Number(iso[1]), ...(iso[2] ? { m: Number(iso[2]) } : {}), ...(iso[2] && iso[3] ? { d: Number(iso[3]) } : {}) };
  return parseDate(t);
}

/** The caption of an inline `[[File:…|thumb|Caption]]`: its last option that isn't a layout keyword. */
function inlineCaption(wikitext: string, file: string): string {
  const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ _]');
  const m = new RegExp(`\\[\\[(?:File|Image):${esc}\\|((?:[^\\[\\]]|\\[\\[[^\\]]*\\]\\])*)\\]\\]`, 'i').exec(wikitext);
  if (!m) return '';
  const last = m[1]!.split('|').pop()!.trim();
  return /^(thumb|thumbnail|frame|frameless|left|right|center|centre|none|upright.*|\d+px|x?\d+px|border|alt=.*)$/i.test(last) ? '' : stripMarkup(last);
}

export type { RowCandidate };
