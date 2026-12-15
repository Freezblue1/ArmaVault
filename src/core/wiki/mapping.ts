import type { FuzzyDate } from '../domain/types';
import { toSI, UNITS } from '../units/units';
import type { Candidate, Labels, Origin, RowCandidate } from './candidates';
import type { Entity } from './client';
import { findTemplates, rawEntries, readEntries, stripMarkup } from './wikitext';

/**
 * The mapping table (Round C design §7.3), keyed by field key so it applies to any type that has
 * the field. Each rule reads spec-box parameters through `ctx.get` (parameter names with spaces,
 * lower case) and Wikidata claims, and returns candidates; the collector orders, collapses and
 * picks the default.
 */

export type ReadContext = { entity: Entity | null; labels: Labels; get(name: string): string };
export type Rule = { key: string; prefer?: Origin; read(ctx: ReadContext): Candidate[] };

/** Spec-box templates read for values (and listed under "Also in the article"). */
export const SPEC_BOXES = [
  'Infobox weapon', 'Infobox aircraft', 'Infobox aircraft begin', 'Infobox aircraft type', 'Aircraft specs',
  'Infobox aero engine', 'Infobox aircraft engine', 'Pistonspecs', 'Jetspecs', 'Infobox military conflict',
];

// ---- Spec-box helpers -------------------------------------------------------------------------

const fmt = (n: number) => String(n);

/**
 * Number candidates from a parameter. Text-only entries ("Road:") become a heading for the entries
 * after them. A range offers its upper bound, noted "(of 15–20)".
 */
function numbers(raw: string, defaultUnit: string | null = null, only?: string[]): Candidate[] {
  const out: Candidate[] = [];
  let heading = '';
  for (const r of readEntries(raw)) {
    if (typeof r.value === 'string') {
      if (!/\d/.test(r.value)) heading = r.value;
      continue;
    }
    let unit = r.unit ?? defaultUnit;
    // The parameter's own unit wins over a same-spelled one of another kind: "eng1 kn = 8.8 kn" is kilonewtons, not knots.
    if (r.unit && defaultUnit && UNITS[r.unit]?.quantity !== UNITS[defaultUnit]?.quantity) {
      unit = r.unit.toLowerCase() === defaultUnit.toLowerCase() ? defaultUnit : null;
    }
    if (!unit || (only && !only.includes(unit))) continue;
    const quantity = UNITS[unit]?.quantity;
    const q = quantity ? { quantity } : {};
    const note = [heading, r.note].filter(Boolean).join(' ');
    if (typeof r.value === 'number') {
      out.push({ kind: 'number', si: toSI(r.value, unit), note, origin: 'wikipedia', ...q });
    } else if (r.value.max !== undefined) {
      const range = `(of ${fmt(r.value.min ?? r.value.max)}–${fmt(r.value.max)})`;
      out.push({ kind: 'number', si: toSI(r.value.max, unit), note: note ? `${note} ${range}` : range, origin: 'wikipedia', ...q });
    }
  }
  return out;
}

/** The first figure of a parameter ("492", "34,248 <br/>+603 …", "5 (commander, …)"). */
function firstFigure(raw: string, unit = 'count'): Candidate[] {
  const r = readEntries(raw).find((e) => typeof e.value !== 'string');
  if (!r) return [];
  const v = typeof r.value === 'number' ? r.value : (r.value as { min?: number; max?: number }).min ?? (r.value as { max?: number }).max;
  return v === undefined ? [] : [{ kind: 'number', si: toSI(v, unit), note: r.note, origin: 'wikipedia' }];
}

/** Aircraft specs number with the unit in the parameter name: `max speed kmh`, else `max speed mph`. */
function specNumber(ctx: ReadContext, base: string, variants: [string, string][]): Candidate[] {
  for (const [suffix, unit] of variants) {
    const raw = ctx.get(`${base} ${suffix}`);
    if (!raw) continue;
    if (unit === 'ft') {
      const inches = Number(stripMarkup(ctx.get(`${base} in`)) || 0);
      const c = numbers(raw, 'ft');
      if (inches && c[0]?.kind === 'number') c[0] = { ...c[0], si: c[0].si + toSI(inches, 'in') };
      return c;
    }
    return numbers(raw, unit);
  }
  return [];
}

const filter = (c: Candidate[], test: (note: string) => boolean) => c.filter((x) => test(x.note));
const OFF_ROAD = /cross|off|terrain|field/i;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = '(January|February|March|April|May|June|July|August|September|October|November|December)';

/** "29 May 1935", "May 29, 1935", "February 1937", "1944", "c. 1944". */
export function parseDate(text: string): FuzzyDate | null {
  const approx = /\b(c\.|ca\.|circa|about|around)\s*/i.test(text) ? { approx: true as const } : {};
  const mon = (s: string) => MONTHS.indexOf(s.toLowerCase()) + 1;
  let m = new RegExp(`\\b(\\d{1,2})\\s+${MONTH}\\s+(\\d{4})`, 'i').exec(text);
  if (m) return { y: Number(m[3]), m: mon(m[2]!), d: Number(m[1]), ...approx };
  m = new RegExp(`${MONTH}\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i').exec(text);
  if (m) return { y: Number(m[3]), m: mon(m[1]!), d: Number(m[2]), ...approx };
  m = new RegExp(`${MONTH}\\s+(\\d{4})`, 'i').exec(text);
  if (m) return { y: Number(m[2]), m: mon(m[1]!), ...approx };
  m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(text);
  return m ? { y: Number(m[1]), ...approx } : null;
}

function dates(raw: string): Candidate[] {
  const out: Candidate[] = [];
  for (const e of rawEntries(raw)) {
    const text = stripMarkup(e);
    const d = parseDate(text);
    if (d) out.push({ kind: 'date', date: d, note: text.split(',').slice(1).join(',').trim(), origin: 'wikipedia' });
  }
  return out;
}

/** A "from–to" span: "1944–1945", "1944–45", "1940–present", or a {{start and end dates}} template. */
function span(raw: string): { from: FuzzyDate | null; to: FuzzyDate | null } {
  const t = findTemplates(raw, ['start and end dates', 'start date', 'start date and age', 'end date', 'end date and age'])[0];
  if (t) {
    const n = (k: number) => {
      const v = Number(t.params.get(String(k)));
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    const at = (i: number): FuzzyDate | null => {
      const y = n(i);
      if (!y) return null;
      const m = n(i + 1);
      const d = n(i + 2);
      return { y, ...(m ? { m } : {}), ...(m && d ? { d } : {}) };
    };
    if (t.name.startsWith('end')) return { from: null, to: at(1) };
    return { from: at(1), to: t.name === 'start and end dates' ? at(4) : null };
  }
  const text = stripMarkup(raw);
  const m = /^(.*?\d{4})\s*(?:–|—|-|to)\s*(.+)$/.exec(text);
  if (!m) return { from: parseDate(text), to: null };
  const from = parseDate(m[1]!);
  let to = parseDate(m[2]!);
  const short = /^(\d{2})\b/.exec(m[2]!.trim());
  if (!to && short && from) to = { y: Math.floor(from.y / 100) * 100 + Number(short[1]) };
  return { from, to };
}

const spanDate = (raw: string, side: 'from' | 'to'): Candidate[] => {
  const d = raw ? span(raw)[side] : null;
  return d ? [{ kind: 'date', date: d, note: '', origin: 'wikipedia' }] : [];
};

/** Choice values from a parameter: link or text per entry, comma lists split when they hold several links. */
function labelsFrom(raw: string): Candidate[] {
  const labels: string[] = [];
  const notes: string[] = [];
  for (const e of rawEntries(raw)) {
    const text = stripMarkup(e);
    const parts = (e.match(/\[\[/g) ?? []).length > 1 ? text.split(/\s*,\s*/) : [text];
    for (const p of parts) {
      const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(p);
      const label = (m ? m[1]! : p).trim();
      if (!label || labels.includes(label)) continue;
      labels.push(label);
      if (m) notes.push(`${label} (${m[2]!.trim()})`);
    }
  }
  return labels.length ? [{ kind: 'labels', labels, note: notes.join(', '), origin: 'wikipedia' }] : [];
}

const textFrom = (raw: string): Candidate[] => {
  const text = rawEntries(raw).map(stripMarkup).filter(Boolean).join('; ');
  return text ? [{ kind: 'text', text, note: '', origin: 'wikipedia' }] : [];
};

/** Links that name a cartridge, a fuel or a general concept, not a gun or engine card. */
const GENERIC_LINK = /^(petrol|gasoline|diesel( engine)?|diesel fuel|v\d+ engine|inline engine|radial engine|flat engine|piston|aircraft engine|machine gun|cannon|autocannon|torsion bar|supercharger|turbocharger|gas turbine|caliber|calibre|.*\d\s*[x×]\s*\d.*|[\d.,]+\s*(mm|cm|in))$/i;

function linksOf(entry: string): { title: string; text: string }[] {
  return [...entry.matchAll(/\[\[([^|\]#]+)(?:#[^|\]]*)?(?:\|([^\]]*))?\]\]/g)]
    .map((m) => ({ title: m[1]!.trim(), text: stripMarkup(m[2] ?? m[1]!) }))
    .filter((l) => !GENERIC_LINK.test(l.title) && !/^(file|image|category):/i.test(l.title));
}

const countOf = (text: string) => {
  const m = /^\s*(\d+)\s*(?:×|x)\s*/i.exec(text);
  return m ? Number(m[1]) : undefined;
};

/** One row per entry that links somewhere: "2× [[MG 34]] … with 300 rpg". */
function linkRows(raw: string, allLinks = false): RowCandidate[] {
  const rows: RowCandidate[] = [];
  for (const e of rawEntries(raw)) {
    const links = linksOf(e);
    if (!links.length) continue;
    const text = stripMarkup(e);
    const rounds = /(\d[\d,]*)\s*(?:rpg|rounds per gun|rounds)\b/i.exec(text);
    const numbers: Record<string, number> = rounds ? { rounds: Number(rounds[1]!.replace(/,/g, '')) } : {};
    for (const link of allLinks ? links : links.slice(0, 1)) rows.push({ link, count: countOf(text) ?? 1, numbers });
  }
  return rows;
}

const rowsCandidate = (rows: RowCandidate[], origin: Origin = 'wikipedia'): Candidate[] =>
  rows.length ? [{ kind: 'rows', rows, note: '', origin }] : [];

const POWER_UNITS = ['hp_metric', 'hp_mech', 'kW'];
const THRUST_UNITS = ['kN', 'lbf', 'kgf'];
/** Power (W) and thrust (N) figures of a parameter, in entry order. */
const powers = (raw: string): number[] => numbers(raw, null, POWER_UNITS).map((c) => (c as { si: number }).si);
const thrusts = (raw: string): number[] => numbers(raw, null, THRUST_UNITS).map((c) => (c as { si: number }).si);

function engineRows(ctx: ReadContext): RowCandidate[] {
  const rows = linkRows(ctx.get('engine'));
  const power = powers(ctx.get('engine power'))[0];
  if (rows.length === 1 && power !== undefined) rows[0]!.numbers = { power_each: power / (rows[0]!.count ?? 1) };
  for (const n of [1, 2]) {
    const name = ctx.get(`eng${n} name`);
    const link = linksOf(name)[0] ?? (stripMarkup(name) ? { title: stripMarkup(name), text: stripMarkup(name) } : null);
    if (!link) continue;
    const count = Number(stripMarkup(ctx.get(`eng${n} number`))) || 1;
    const numbers: Record<string, number> = {};
    const kw = numbers1(ctx.get(`eng${n} kw`), 'kW') ?? numbers1(ctx.get(`eng${n} hp`), 'hp_mech') ?? numbers1(ctx.get(`eng${n} shp`), 'hp_mech');
    const note = ctx.get(`eng${n} note`);
    const power = kw ?? powers(note)[0];
    if (power !== undefined) numbers.power_each = power;
    const thrust = numbers1(ctx.get(`eng${n} kn`), 'kN') ?? numbers1(ctx.get(`eng${n} lbf`), 'lbf') ?? thrusts(note)[0];
    if (thrust !== undefined) numbers.thrust_dry_each = thrust;
    const ab = numbers1(ctx.get(`eng${n} kn-ab`), 'kN') ?? numbers1(ctx.get(`eng${n} lbf-ab`), 'lbf');
    if (ab !== undefined) numbers.thrust_ab_each = ab;
    rows.push({ link, count, numbers });
  }
  return rows;
}

function numbers1(raw: string, unit: string): number | undefined {
  const c = numbers(raw, unit)[0];
  return c?.kind === 'number' ? c.si : undefined;
}

/** "bore (71 calibres)", "L/71". */
function calibers(raw: string): Candidate[] {
  const text = stripMarkup(raw);
  const m = /(\d+(?:\.\d+)?)\s*(?:calibres|calibers|calibre|caliber|cal)\b/i.exec(text) ?? /\bL\s*\/\s*(\d+(?:\.\d+)?)/.exec(text);
  return m ? [{ kind: 'number', si: Number(m[1]), note: '', origin: 'wikipedia' }] : [];
}

// ---- Wikidata helpers -------------------------------------------------------------------------

/** Wikidata unit items → factor to SI. Others aren't offered. */
const WD_UNITS: Record<string, number> = {
  Q11570: 1, Q191118: 1000, Q11573: 1, Q174728: 0.01, Q174789: 0.001, Q180154: 1 / 3.6, Q11574: 1,
};

const claims = (e: Entity | null, prop: string) => (e?.claims[prop] ?? []).filter((c) => c.rank !== 'deprecated')
  .sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'));

function wdQuantity(ctx: ReadContext, prop: string, dimensionless = false): Candidate[] {
  return claims(ctx.entity, prop).flatMap((c) => {
    const v = c.value as { amount?: string; unit?: string };
    if (typeof v?.amount !== 'string') return [];
    const unit = (v.unit ?? '1').split('/').pop()!;
    const factor = unit === '1' ? (dimensionless ? 1 : undefined) : WD_UNITS[unit];
    return factor === undefined ? [] : [{ kind: 'number' as const, si: Number(v.amount) * factor, note: '', origin: 'wikidata' as const }];
  });
}

function wdDate(ctx: ReadContext, prop: string): Candidate[] {
  return claims(ctx.entity, prop).flatMap((c) => {
    const v = c.value as { time?: string; precision?: number };
    const m = /^\+?(-?\d+)-(\d\d)-(\d\d)/.exec(v?.time ?? '');
    if (!m || (v.precision ?? 0) < 9) return [];
    const date: FuzzyDate = { y: Number(m[1]) };
    if (v.precision! >= 10 && Number(m[2])) date.m = Number(m[2]);
    if (v.precision! >= 11 && date.m && Number(m[3])) date.d = Number(m[3]);
    return [{ kind: 'date' as const, date, note: '', origin: 'wikidata' as const }];
  });
}

const wdIds = (ctx: ReadContext, prop: string) =>
  claims(ctx.entity, prop).flatMap((c) => {
    const id = (c.value as { id?: string } | null)?.id;
    return typeof id === 'string' ? [id] : [];
  });

function wdLabels(ctx: ReadContext, prop: string): Candidate[] {
  const labels = wdIds(ctx, prop).map((id) => ctx.labels.get(id)?.label ?? id);
  return labels.length ? [{ kind: 'labels', labels, note: '', origin: 'wikidata' }] : [];
}

function wdRows(ctx: ReadContext, prop: string, pick: (ids: string[]) => string[] = (ids) => ids): Candidate[] {
  const rows = pick(wdIds(ctx, prop)).map((id): RowCandidate => {
    const l = ctx.labels.get(id);
    return { link: { title: l?.enwiki ?? l?.label ?? id, text: l?.label ?? id }, numbers: {} };
  });
  return rowsCandidate(rows, 'wikidata');
}

// ---- The table --------------------------------------------------------------------------------

const AIR_LEN: [string, string][] = [['m', 'm'], ['ft', 'ft']];

export const RULES: Rule[] = [
  // Origin
  { key: 'nations', prefer: 'wikidata', read: (c) => [...wdLabels(c, 'P495'), ...labelsFrom(c.get('origin') || c.get('national origin'))] },
  { key: 'manufacturers', prefer: 'wikidata', read: (c) => [...wdLabels(c, 'P176'), ...labelsFrom(c.get('manufacturer'))] },
  { key: 'designers', prefer: 'wikidata', read: (c) => [...wdLabels(c, 'P287'), ...labelsFrom(c.get('designer'))] },
  // Service
  { key: 'first_prototype', prefer: 'wikidata', read: (c) => [...wdDate(c, 'P606'), ...dates(c.get('first flight'))] },
  {
    key: 'service_entry', prefer: 'wikidata',
    read: (c) => [...wdDate(c, 'P729'), ...dates(c.get('introduction') || c.get('introduced')), ...spanDate(c.get('service'), 'from')],
  },
  { key: 'retirement', prefer: 'wikidata', read: (c) => [...wdDate(c, 'P730'), ...dates(c.get('retired')), ...spanDate(c.get('service'), 'to')] },
  { key: 'number_built', read: (c) => [...firstFigure(c.get('number') || c.get('number built')), ...wdQuantity(c, 'P1092', true)] },
  { key: 'crew', read: (c) => firstFigure(c.get('crew')) },
  // Dimensions and weights
  { key: 'combat_weight', read: (c) => [...numbers(c.get('weight')), ...wdQuantity(c, 'P2067')] },
  { key: 'length_hull', read: (c) => [...filter(numbers(c.get('length')), (n) => !/gun/i.test(n)), ...wdQuantity(c, 'P2043')] },
  { key: 'length_gun', read: (c) => filter(numbers(c.get('length')), (n) => /gun/i.test(n)) },
  { key: 'length', read: (c) => [...specNumber(c, 'length', AIR_LEN), ...wdQuantity(c, 'P2043')] },
  { key: 'wingspan', read: (c) => [...specNumber(c, 'span', AIR_LEN), ...wdQuantity(c, 'P2050')] },
  { key: 'width', read: (c) => [...numbers(c.get('width')), ...wdQuantity(c, 'P2049')] },
  { key: 'height', read: (c) => [...(c.get('height m') || c.get('height ft') ? specNumber(c, 'height', AIR_LEN) : numbers(c.get('height'))), ...wdQuantity(c, 'P2048')] },
  { key: 'wing_area', read: (c) => specNumber(c, 'wing area', [['sqm', 'm2'], ['sqft', 'ft2']]) },
  { key: 'empty_weight', read: (c) => specNumber(c, 'empty weight', [['kg', 'kg'], ['lb', 'lb']]) },
  { key: 'loaded_weight', read: (c) => specNumber(c, 'gross weight', [['kg', 'kg'], ['lb', 'lb']]) },
  { key: 'mtow', read: (c) => specNumber(c, 'max takeoff weight', [['kg', 'kg'], ['lb', 'lb']]) },
  // Mobility and performance
  { key: 'speed_road', read: (c) => filter(numbers(c.get('speed')), (n) => !OFF_ROAD.test(n)) },
  { key: 'speed_offroad', read: (c) => filter(numbers(c.get('speed')), (n) => OFF_ROAD.test(n)) },
  { key: 'range_road', read: (c) => filter(numbers(c.get('vehicle range')), (n) => !OFF_ROAD.test(n)) },
  { key: 'range_offroad', read: (c) => filter(numbers(c.get('vehicle range')), (n) => OFF_ROAD.test(n)) },
  { key: 'max_speed', read: (c) => specNumber(c, 'max speed', [['kmh', 'km_h'], ['mph', 'mph'], ['kn', 'kn']]) },
  {
    key: 'max_speed_alt',
    read: (c) => {
      const first = rawEntries(c.get('max speed note'))[0];
      if (!first) return [];
      const text = stripMarkup(first);
      if (/sea level/i.test(text)) return [{ kind: 'number', si: 0, note: 'sea level', origin: 'wikipedia' }];
      // "560 km/h at 6,000 m": the altitude follows "at"; a lone figure is taken only if it is a length.
      const at = /\bat\s+([\d,]+(?:\.\d+)?)\s*(m|ft)\b/.exec(text);
      if (at) return [{ kind: 'number', si: toSI(Number(at[1]!.replace(/,/g, '')), at[2]!), note: '', origin: 'wikipedia', quantity: 'length' }];
      return numbers(first).filter((n) => n.kind === 'number' && n.quantity === 'length').slice(0, 1);
    },
  },
  { key: 'range', read: (c) => specNumber(c, 'range', [['km', 'km'], ['mi', 'mi']]) },
  { key: 'ferry_range', read: (c) => specNumber(c, 'ferry range', [['km', 'km'], ['mi', 'mi']]) },
  { key: 'ceiling', read: (c) => specNumber(c, 'ceiling', [['m', 'm'], ['ft', 'ft']]) },
  { key: 'climb_rate', read: (c) => specNumber(c, 'climb rate', [['ms', 'm_s'], ['ftmin', 'ft_min']]) },
  { key: 'suspension', read: (c) => labelsFrom(c.get('suspension')).map((x) => (x.kind === 'labels' ? { ...x, labels: x.labels.slice(0, 1) } : x)) },
  { key: 'transmission', read: (c) => textFrom(c.get('transmission')) },
  // Tables
  { key: 'engines', read: (c) => [...rowsCandidate(engineRows(c)), ...wdRows(c, 'P516')] },
  { key: 'main_guns', read: (c) => [...rowsCandidate(linkRows(c.get('primary armament'))), ...wdRows(c, 'P520', (ids) => ids.slice(0, 1))] },
  { key: 'secondary_weapons', read: (c) => [...rowsCandidate(linkRows(c.get('secondary armament'))), ...wdRows(c, 'P520', (ids) => ids.slice(1))] },
  { key: 'guns', read: (c) => [...rowsCandidate(linkRows(c.get('guns'))), ...wdRows(c, 'P520')] },
  { key: 'engagements', read: (c) => [...rowsCandidate(linkRows(c.get('wars'), true)), ...wdRows(c, 'P607')] },
  // Guns
  { key: 'caliber', read: (c) => numbers(c.get('caliber')) },
  { key: 'barrel_length', read: (c) => numbers(c.get('part length') || c.get('barrel length')) },
  { key: 'barrel_calibers', read: (c) => calibers(c.get('part length') || c.get('barrel length')) },
  { key: 'rate_of_fire', read: (c) => numbers(c.get('rate'), 'rpm') },
  // Engines
  { key: 'displacement', read: (c) => numbers(c.get('displacement')) },
  { key: 'power', read: (c) => numbers(c.get('power'), null, POWER_UNITS) },
  { key: 'thrust_dry', read: (c) => numbers(c.get('thrust'), null, THRUST_UNITS) },
  { key: 'dry_weight', read: (c) => [...numbers(c.get('weight')), ...wdQuantity(c, 'P2067')] },
  // Conflicts
  { key: 'start', prefer: 'wikidata', read: (c) => [...wdDate(c, 'P580'), ...spanDate(c.get('date'), 'from')] },
  { key: 'end', prefer: 'wikidata', read: (c) => [...wdDate(c, 'P582'), ...spanDate(c.get('date'), 'to')] },
  { key: 'place', read: (c) => textFrom(c.get('location') || c.get('place')) },
  { key: 'outcome_summary', read: (c) => textFrom(c.get('result')) },
];
