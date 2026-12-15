import type { FuzzyDate, NumberConfig, Quantity } from '../domain/types';
import { UNITS } from '../units/units';
import type { Article, Entity } from './client';
import { RULES, SPEC_BOXES, type ReadContext } from './mapping';
import { findTemplates, stripMarkup, type Template } from './wikitext';

/**
 * Turns an article's spec box and its Wikidata item into candidate values per field (Round C
 * design §7.3). Each field gets every value found, in default-pick order, with one preselected.
 */

export type Origin = 'wikipedia' | 'wikidata';
export type RowCandidate = { link: { title: string; text: string } | null; count?: number; numbers: Record<string, number> };
export type Candidate =
  /** `quantity`: what the written unit measures, when the entry had one (checked against the field). */
  | { kind: 'number'; si: number; note: string; origin: Origin; quantity?: Quantity }
  | { kind: 'date'; date: FuzzyDate; note: string; origin: Origin }
  | { kind: 'text'; text: string; note: string; origin: Origin }
  | { kind: 'labels'; labels: string[]; note: string; origin: Origin }
  | { kind: 'rows'; rows: RowCandidate[]; note: string; origin: Origin };
export type Found = { fieldKey: string; candidates: Candidate[]; defaultIndex: number };
export type AlsoLine = { label: string; text: string };
export type Labels = Map<string, { label: string; enwiki: string | null }>;

/** Every field key some mapping fills (the import button shows only for types that have one). */
/** What a number field accepts: its quantity and the quantities of its metric and imperial units. */
export function fieldQuantities(cfg: NumberConfig): Quantity[] {
  return [...new Set([cfg.quantity, UNITS[cfg.unit.metric]?.quantity, UNITS[cfg.unit.imperial]?.quantity].filter((q): q is Quantity => !!q))];
}

export function importableKeys(): Set<string> {
  return new Set(RULES.map((r) => r.key));
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

function sameValue(a: Candidate, b: Candidate): boolean {
  switch (a.kind) {
    case 'number':
      return b.kind === 'number' && Math.abs(a.si - b.si) <= 1e-9 * Math.max(1, Math.abs(a.si));
    case 'date':
      return b.kind === 'date' && a.date.y === b.date.y && a.date.m === b.date.m && a.date.d === b.date.d && !a.date.approx === !b.date.approx;
    case 'text':
      return b.kind === 'text' && fold(a.text) === fold(b.text);
    case 'labels':
      return b.kind === 'labels' && a.labels.length === b.labels.length && a.labels.every((l, i) => fold(l) === fold(b.labels[i]!));
    case 'rows': {
      const key = (r: RowCandidate) => `${fold(r.link?.title ?? '')}×${r.count ?? ''}`;
      return b.kind === 'rows' && a.rows.map(key).join('|') === b.rows.map(key).join('|');
    }
  }
}

/** Fields whose spec-box default is the entry noted "maximum" (Tiger II: "Maximum, road"). */
const PREFER_MAX_NOTE = new Set(['speed_road', 'speed_offroad', 'max_speed']);
/** Fields whose spec-box default is the largest figure (engine power lists takeoff, combat, continuous). */
const PREFER_LARGEST = new Set(['power']);

function defaultIndex(key: string, cands: Candidate[]): number {
  if (cands[0]!.origin === 'wikidata') return 0;
  let n = cands.findIndex((c) => c.origin !== 'wikipedia');
  if (n === -1) n = cands.length;
  const group = cands.slice(0, n);
  if (PREFER_MAX_NOTE.has(key)) {
    const i = group.findIndex((c) => /\bmax(imum)?\b/i.test(c.note));
    if (i !== -1) return i;
  }
  if (PREFER_LARGEST.has(key)) {
    let best = 0;
    group.forEach((c, i) => {
      const b = group[best]!;
      if (c.kind === 'number' && b.kind === 'number' && c.si > b.si) best = i;
    });
    return best;
  }
  return group.length - 1;
}

const SKIP_ALSO = /^(is[ _].*|image.*|caption|alt|name|spec label|ref|prime units\?|more .*|.* note|\d+|coordinates|map.*|conflict|logo.*|signature|embed|module)$/;

/**
 * `quantities`: what each number field measures (its quantity and those of its display units); a figure
 * written in a unit of another quantity ("170 km" for a speed) is left out rather than stored wrong.
 */
export function collectCandidates(
  article: Article, entity: Entity | null, labels: Labels, fieldKeys: Set<string>, quantities: Map<string, Quantity[]> = new Map(),
): { found: Found[]; also: AlsoLine[] } {
  const boxes: Template[] = findTemplates(article.wikitext, SPEC_BOXES);
  const used = new Set<string>();
  let touched: string[] = [];
  const ctx: ReadContext = {
    entity,
    labels,
    get(name) {
      touched.push(name);
      for (const b of boxes) {
        const v = b.params.get(name);
        if (v !== undefined && stripMarkup(v) !== '') return v;
      }
      return '';
    },
  };

  const found: Found[] = [];
  for (const rule of RULES) {
    if (!fieldKeys.has(rule.key)) continue;
    touched = [];
    const q = quantities.get(rule.key);
    const raw = rule.read(ctx).filter((c) => c.kind !== 'number' || !c.quantity || !q || q.includes(c.quantity));
    const prefer = rule.prefer ?? 'wikipedia';
    const ordered = [...raw.filter((c) => c.origin === prefer), ...raw.filter((c) => c.origin !== prefer)];
    const cands: Candidate[] = [];
    for (const c of ordered) if (!cands.some((k) => sameValue(k, c))) cands.push(c);
    if (cands.some((c) => c.origin === 'wikipedia')) for (const t of touched) used.add(t);
    if (cands.length) found.push({ fieldKey: rule.key, candidates: cands, defaultIndex: defaultIndex(rule.key, cands) });
  }

  const also: AlsoLine[] = [];
  for (const b of boxes) {
    for (const [k, v] of b.params) {
      if (used.has(k) || SKIP_ALSO.test(k)) continue;
      const text = stripMarkup(v);
      const label = k.charAt(0).toUpperCase() + k.slice(1);
      if (text && !also.some((a) => a.label === label)) also.push({ label, text });
    }
  }
  return { found, also };
}
