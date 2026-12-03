import type { SqlDriver } from '../db/driver';
import { fuzzyBounds, fuzzySortKey, isValidFuzzy } from '../domain/fuzzy-date';
import type { FuzzyDate } from '../domain/types';
import type { Clock } from '../ids';
import type { LibraryQuery } from '../search/query-types';
import { slug } from '../text';
import { fuzzyToYearFraction } from '../timeline/scale';
import type { LibraryRepo } from './library-repo';

export type TimelineGroupBy = 'nations' | 'family' | 'role' | 'type';
export type TimelineBar = {
  cardId: string;
  name: string;
  typeKey: string;
  groupKey: string;
  start: FuzzyDate;
  /** Null when still in service (openEnd) or for a prototype with no end. */
  end: FuzzyDate | null;
  openEnd: boolean;
  prototypeOnly: boolean;
  startApprox: boolean;
  endApprox: boolean;
};
export type TimelineGroup = { key: string; label: string; bars: TimelineBar[] };
export type TimelineBand = { conflictId: string; name: string; kind: 'war' | 'other'; start: FuzzyDate; end: FuzzyDate | null };
export type TimelineData = {
  groups: TimelineGroup[];
  bands: TimelineBand[];
  span: { from: number; to: number };
  /** Cards matching the query with neither service entry nor first prototype. */
  noDates: number;
  /** Cards matching the query beyond the row limit. */
  capped: number;
};

export const TIMELINE_LIMIT = 5000;
export const NOT_SET_KEY = '_none';
const CHUNK = 500;
const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

function parseDate(json: unknown): FuzzyDate | null {
  if (typeof json !== 'string') return null;
  try {
    const d = JSON.parse(json) as FuzzyDate;
    return d && typeof d === 'object' && isValidFuzzy(d) ? d : null;
  } catch {
    return null;
  }
}

const byStartThenName = (a: { start: FuzzyDate; name: string }, b: { start: FuzzyDate; name: string }) =>
  fuzzySortKey(a.start) - fuzzySortKey(b.start) || a.name.localeCompare(b.name);

type CardRow = { id: string; name: string; type_key: string; type_name: string; entry: string | null; retired: string | null; proto: string | null; status: string | null };
type ConflictRow = { id: string; name: string; start: string | null; end: string | null };

export class TimelineRepo {
  constructor(private readonly db: SqlDriver, private readonly library: LibraryRepo, private readonly clock: Clock) {}

  private async chunked<T>(ids: string[], run: (part: string[]) => Promise<T[]>): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await run(ids.slice(i, i + CHUNK))));
    return out;
  }

  /** Grouped service-life bars and war bands for a library query (Phase 4 design §6.1). */
  async bars(q: LibraryQuery, groupBy: TimelineGroupBy, limit = TIMELINE_LIMIT): Promise<TimelineData> {
    const { total, items } = await this.library.search(q, { limit, offset: 0 });
    const ids = items.map((i) => i.id);
    const rows = await this.chunked(ids, (part) => this.db.query<CardRow>(
      `SELECT c.id, c.name, t.key AS type_key, t.name AS type_name,
              json_extract(c.data, '$.service_entry.v') AS entry, json_extract(c.data, '$.retirement.v') AS retired,
              json_extract(c.data, '$.first_prototype.v') AS proto, json_extract(c.data, '$.service_status.v') AS status
         FROM card c JOIN card_type t ON t.id = c.card_type_id WHERE c.id IN (${marks(part.length)})`,
      part,
    ));

    type Base = Omit<TimelineBar, 'groupKey'>;
    const bases: Base[] = [];
    let noDates = 0;
    for (const r of rows) {
      const entry = parseDate(r.entry);
      const proto = parseDate(r.proto);
      const retired = parseDate(r.retired);
      const prototypeOnly = r.status === 'prototype_only' || (!entry && proto !== null);
      const start = prototypeOnly ? proto ?? entry : entry;
      if (!start) {
        noDates++;
        continue;
      }
      let end: FuzzyDate | null = r.status === 'in_service' ? null : retired;
      // A retirement recorded before service entry still gets a bar: to the end of the start year.
      if (end && fuzzyBounds(end).end < fuzzyBounds(start).start) end = { y: start.y };
      bases.push({
        cardId: r.id, name: r.name, typeKey: r.type_key, start, end,
        openEnd: end === null && !prototypeOnly, prototypeOnly,
        startApprox: start.approx === true, endApprox: end?.approx === true,
      });
    }

    const groups = await this.group(bases, rows, groupBy);
    const thisYear = new Date(this.clock()).getUTCFullYear();
    const bands = await this.bands(bases.map((b) => b.cardId));
    return { groups, bands, span: this.span(bases, bands, thisYear), noDates, capped: Math.max(0, total - items.length) };
  }

  private async group(bases: Omit<TimelineBar, 'groupKey'>[], rows: CardRow[], groupBy: TimelineGroupBy): Promise<TimelineGroup[]> {
    const groups = new Map<string, TimelineGroup>();
    const put = (key: string, label: string, bar: Omit<TimelineBar, 'groupKey'>) => {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { key, label, bars: [] }));
      g.bars.push({ ...bar, groupKey: key });
    };

    if (groupBy === 'type') {
      const typeName = new Map(rows.map((r) => [r.type_key, r.type_name]));
      for (const b of bases) put(b.typeKey, typeName.get(b.typeKey) ?? b.typeKey, b);
    } else {
      const path = groupBy === 'nations' ? 'nations' : groupBy === 'family' ? 'family' : 'role';
      const values = await this.chunked(bases.map((b) => b.cardId), (part) => this.db.query<{ card_id: string; key: string }>(
        `SELECT DISTINCT card_id, key FROM card_index WHERE path = ? AND key IS NOT NULL AND card_id IN (${marks(part.length)})`,
        [path, ...part],
      ));
      const keysOf = new Map<string, string[]>();
      for (const v of values) keysOf.set(v.card_id, [...(keysOf.get(v.card_id) ?? []), v.key]);
      const labels = await this.db.query<{ list: string; key: string; label: string }>(
        `SELECT l.key AS list, i.key, i.label FROM choice_item i JOIN choice_list l ON l.id = i.choice_list_id
          WHERE l.key = ? OR l.key LIKE 'roles\\_%' ESCAPE '\\'`,
        [groupBy === 'nations' ? 'nations' : 'families'],
      );
      const label = new Map(labels.map((l) => [`${l.list}|${l.key}`, l.label]));
      for (const b of bases) {
        const keys = keysOf.get(b.cardId) ?? [];
        if (!keys.length) continue;
        for (const k of keys) {
          if (groupBy === 'role') {
            const text = label.get(`roles_${b.typeKey}|${k}`) ?? k;
            put(slug(text) || k, text, b);
          } else {
            put(k, label.get(`${groupBy === 'nations' ? 'nations' : 'families'}|${k}`) ?? k, b);
          }
        }
      }
      for (const b of bases) if (!(keysOf.get(b.cardId) ?? []).length) put(NOT_SET_KEY, 'Not set', b);
    }

    const out = [...groups.values()];
    for (const g of out) g.bars.sort(byStartThenName);
    return out.sort((a, b) => (a.key === NOT_SET_KEY ? 1 : b.key === NOT_SET_KEY ? -1 : a.label.localeCompare(b.label)));
  }

  /** Wars from the owner's list plus conflicts the shown cards fought in; dateless ones skipped. */
  private async bands(shownIds: string[]): Promise<TimelineBand[]> {
    const select = `SELECT c.id, c.name, json_extract(c.data, '$.start.v') AS start, json_extract(c.data, '$.end.v') AS end
                      FROM card c JOIN card_type t ON t.id = c.card_type_id AND t.key = 'conflict'
                     WHERE c.deleted_at IS NULL AND COALESCE(json_extract(c.data, '$.timeline_band.v'), '') <> 'no'`;
    const wars = await this.db.query<ConflictRow>(`${select} AND json_extract(c.data, '$.kind.v') = 'war'`);
    const warIds = new Set(wars.map((w) => w.id));
    const fought = [...new Set((await this.chunked(shownIds, (part) => this.db.query<{ key: string }>(
      `SELECT DISTINCT key FROM card_index WHERE path = 'engagements.conflict' AND key IS NOT NULL AND card_id IN (${marks(part.length)})`,
      part,
    ))).map((r) => r.key))].filter((id) => !warIds.has(id));
    const others = await this.chunked(fought, (part) => this.db.query<ConflictRow>(`${select} AND c.id IN (${marks(part.length)})`, part));

    const toBands = (list: ConflictRow[], kind: 'war' | 'other'): TimelineBand[] => list
      .flatMap((c) => {
        const start = parseDate(c.start);
        return start ? [{ conflictId: c.id, name: c.name, kind, start, end: parseDate(c.end) }] : [];
      })
      .sort(byStartThenName);
    return [...toBands(wars, 'war'), ...toBands(others, 'other')];
  }

  private span(bases: Omit<TimelineBar, 'groupKey'>[], bands: TimelineBand[], thisYear: number): { from: number; to: number } {
    const items = bases.length ? bases : bands;
    if (!items.length) return { from: thisYear - 10, to: thisYear + 1 };
    let from = Infinity;
    let to = -Infinity;
    for (const b of items) {
      const s = fuzzyToYearFraction(b.start, 'start');
      from = Math.min(from, s);
      const open = 'openEnd' in b ? b.openEnd : b.end === null;
      const e = b.end ? fuzzyToYearFraction(b.end, 'end') : open ? thisYear + 1 : s + 1;
      to = Math.max(to, e, s + 1);
    }
    return { from: Math.floor(from), to: Math.ceil(to) };
  }
}
