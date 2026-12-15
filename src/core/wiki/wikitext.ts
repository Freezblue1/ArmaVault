/**
 * Reads Wikipedia source text (Round C design §7.2): finds spec-box templates and turns their
 * parameters into values with units, list entries with notes, links and counts. Nested templates
 * and links are scanned by depth, never by regex.
 */

export type Template = { name: string; params: Map<string, string> };
export type Read = {
  value: number | { min?: number; max?: number } | string;
  unit: string | null;
  count?: number;
  note: string;
  links: string[];
};

/** Wiki unit spellings → keys of `UNITS` (src/core/units/units.ts). A unit not here is not offered. */
export const UNIT_ALIASES: Record<string, string> = {
  // "ton(s)" is left out: US articles mean short tons, British ones long tons.
  t: 't', tonne: 't', tonnes: 't', kg: 'kg', lb: 'lb', lbs: 'lb',
  mm: 'mm', m: 'm', km: 'km', ft: 'ft', in: 'in', ftin: 'ft', mi: 'mi', yd: 'yd',
  'km/h': 'km_h', kmh: 'km_h', kph: 'km_h', mph: 'mph', kn: 'kn', kt: 'kn', knots: 'kn', 'm/s': 'm_s', 'ft/s': 'ft_s',
  PS: 'hp_metric', ps: 'hp_metric', hp: 'hp_mech', bhp: 'hp_mech', shp: 'hp_mech', kW: 'kW', kw: 'kW',
  kN: 'kN', lbf: 'lbf', kgf: 'kgf',
  L: 'L', l: 'L', litres: 'L', liters: 'L', sqm: 'm2', m2: 'm2', 'm²': 'm2', sqft: 'ft2', ft2: 'ft2',
  rpm: 'rpm', 'round per minute': 'rpm', 'rounds per minute': 'rpm', 'rounds/min': 'rpm', 'rd/min': 'rpm',
  '°': 'deg', deg: 'deg',
};

const LIST_TEMPLATES = new Set(['plainlist', 'plain list', 'indented plainlist', 'unbulleted list', 'ubl', 'bulleted list', 'flatlist', 'flat list', 'hlist']);
const RANGE_SEPS = new Set(['-', '–', '—', 'to', '−']);

const normName = (s: string) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

/** Removes comments and references, which may hold `|` or templates of their own. */
function preclean(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '');
}

/** Index of the `}}` closing the template opened at `start` (which points at `{{`), or -1. */
function closeOf(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { depth++; i++; } else if (text[i] === '}' && text[i + 1] === '}') {
      depth--;
      i++;
      if (depth === 0) return i - 1;
    }
  }
  return -1;
}

/** Splits on `sep` at top level (outside nested templates and links). */
function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let curly = 0;
  let square = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === '{{') { curly++; i++; continue; }
    if (two === '}}') { curly = Math.max(0, curly - 1); i++; continue; }
    if (two === '[[') { square++; i++; continue; }
    if (two === ']]') { square = Math.max(0, square - 1); i++; continue; }
    if (curly === 0 && square === 0 && text.startsWith(sep, i)) {
      out.push(text.slice(from, i));
      from = i + sep.length;
    }
  }
  out.push(text.slice(from));
  return out;
}

function parseTemplate(body: string): Template {
  const [rawName = '', ...parts] = splitTop(body, '|');
  const params = new Map<string, string>();
  let pos = 0;
  for (const part of parts) {
    const eq = splitTop(part, '=');
    if (eq.length > 1 && /^[^\n{}[\]]+$/.test(eq[0]!.trim()) && eq[0]!.trim() !== '') {
      params.set(normName(eq[0]!), eq.slice(1).join('=').trim());
    } else {
      params.set(String(++pos), part.trim());
    }
  }
  return { name: normName(rawName), params };
}

/** A parameter by name; `engine_power` and `engine power` are the same parameter. */
export function param(t: Template, key: string): string {
  return t.params.get(normName(key)) ?? '';
}

/** Every template (at any depth) whose name is one of `names`, in source order. */
export function findTemplates(wikitext: string, names: string[]): Template[] {
  const want = new Set(names.map(normName));
  const text = preclean(wikitext);
  const out: Template[] = [];
  for (let i = text.indexOf('{{'); i !== -1; i = text.indexOf('{{', i + 2)) {
    const end = closeOf(text, i);
    if (end === -1) break;
    const body = text.slice(i + 2, end);
    const name = normName(body.split(/[|}]/, 1)[0] ?? '');
    if (want.has(name)) out.push(parseTemplate(body));
  }
  return out;
}

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  const t = s.replace(/,/g, '').trim();
  return /^[-+]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
};

/** Text a template stands for, for display. */
function renderTemplate(t: Template): string {
  const pos = (k: number) => t.params.get(String(k)) ?? '';
  switch (t.name) {
    case 'convert':
    case 'cvt': {
      const c = readConvert(t);
      if (!c) return '';
      const unit = pos(c.rangeSep ? 4 : 2);
      return typeof c.value === 'number' ? `${c.value} ${unit}` : `${c.value.min}–${c.value.max} ${unit}`;
    }
    case 'lang':
      return t.params.get('2') ?? '';
    case 'nowrap':
    case 'nobr':
    case 'small':
    case 'abbr':
      return pos(1);
    default:
      if (LIST_TEMPLATES.has(t.name)) return [...t.params.entries()].filter(([k]) => /^\d+$/.test(k)).map(([, v]) => v).join(', ');
      return '';
  }
}

function readConvert(t: Template): { value: number | { min: number; max: number }; unit: string; rangeSep: boolean } | null {
  const p = (k: number) => t.params.get(String(k))?.trim();
  const a = num(p(1));
  if (a === null) return null;
  const sep = p(2);
  if (sep !== undefined && RANGE_SEPS.has(sep)) {
    const b = num(p(3));
    if (b === null) return null;
    return { value: { min: Math.min(a, b), max: Math.max(a, b) }, unit: p(4) ?? '', rangeSep: true };
  }
  // {{convert|20|ft|7|in|m}}: feet and inches.
  if (sep === 'ft' && p(4) === 'in') {
    const inches = num(p(3));
    if (inches !== null) return { value: a + inches / 12, unit: 'ft', rangeSep: false };
  }
  return { value: a, unit: sep ?? '', rangeSep: false };
}

/** Replaces templates (innermost first) with their display text, links with their text. */
function flatten(text: string): string {
  let s = text;
  for (let guard = 0; guard < 50 && s.includes('{{'); guard++) {
    const next = s.replace(/\{\{([^{}]*)\}\}/g, (_m, body: string) => renderTemplate(parseTemplate(body)));
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&times;/g, '×')
    .replace(/&amp;/g, '&');
}

/** Plain text of a parameter: no refs, comments, markup or footnote templates. */
export function stripMarkup(text: string): string {
  return flatten(preclean(text)).replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').trim();
}

/** Splits a parameter into list entries (list templates, bullets, `<br />`, `::::` lines). */
function entries(param: string): string[] {
  const text = preclean(param).trim();
  // A list template wrapping the whole value.
  if (text.startsWith('{{') && closeOf(text, 0) === text.length - 2) {
    const t = parseTemplate(text.slice(2, -2));
    if (LIST_TEMPLATES.has(t.name)) {
      const items = [...t.params.entries()].filter(([k]) => /^\d+$/.test(k)).map(([, v]) => v);
      return items.flatMap((v) => entries(v));
    }
  }
  return splitTop(text.replace(/<br\s*\/?>/gi, '\n'), '\n')
    .map((l) => l.replace(/^[*:#\s]+/, '').trim())
    .filter(Boolean);
}

/** Drops stray brackets and separators around a note ("Road:", "with gun forward)"). */
function tidyNote(s: string): string {
  let t = s.replace(/\s+/g, ' ').trim().replace(/^[,;:–-]+\s*/, '').replace(/[,;:]+$/, '').trim();
  const open = (t.match(/\(/g) ?? []).length;
  const close = (t.match(/\)/g) ?? []).length;
  if (close > open) t = t.replace(/\)\s*$/, '').trim();
  if (open > close) t = t.replace(/^\(\s*/, '').trim();
  if (/^\(.*\)$/.test(t) && (t.match(/\(/g) ?? []).length === 1) t = t.slice(1, -1).trim();
  return t;
}

const PLAIN_NUMBER = /(\d[\d,]*(?:\.\d+)?)(?:\s*(–|-|—|−|to)\s*(\d[\d,]*(?:\.\d+)?))?/;

function unitAt(rest: string): { unit: string | null; length: number } {
  const m = /^\s*(rounds? per minute|rounds\/min|rd\/min|km\/h|m\/s|ft\/s|m²|°|[A-Za-z]+)/.exec(rest);
  if (!m) return { unit: null, length: 0 };
  const word = m[1]!;
  const unit = UNIT_ALIASES[word] ?? UNIT_ALIASES[word.toLowerCase()] ?? null;
  return unit ? { unit, length: m[0].length } : { unit: null, length: 0 };
}

function readEntry(raw: string): Read {
  const links = [...raw.matchAll(/\[\[([^|\]#]+)(?:#[^|\]]*)?(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]!.trim());
  let text = raw;
  let count: number | undefined;
  const countMatch = /^\s*(\d+)\s*(?:×|x|&times;)\s*/i.exec(stripMarkup(text));
  if (countMatch) count = Number(countMatch[1]);

  // A {{convert}} / {{cvt}} gives the value and unit; the rest of the entry is its note.
  const conv = /\{\{\s*(?:convert|cvt)\s*\|/i.exec(text);
  if (conv) {
    const end = closeOf(text, conv.index);
    if (end !== -1) {
      const t = parseTemplate(text.slice(conv.index + 2, end));
      const c = readConvert(t);
      if (c) {
        const unit = UNIT_ALIASES[c.unit] ?? UNIT_ALIASES[c.unit.toLowerCase()] ?? null;
        const note = tidyNote(stripMarkup(text.slice(0, conv.index) + ' ' + text.slice(end + 2)));
        if (unit) return { value: c.value, unit, note, links, ...(count !== undefined ? { count } : {}) };
        return { value: stripMarkup(text.slice(conv.index, end + 2)), unit: null, note, links, ...(count !== undefined ? { count } : {}) };
      }
    }
  }

  text = stripMarkup(text);
  const body = countMatch ? text.slice(countMatch[0].length) : text;
  const m = countMatch ? null : PLAIN_NUMBER.exec(body);
  if (m) {
    const a = num(m[1])!;
    const b = m[3] !== undefined ? num(m[3]) : null;
    const after = body.slice(m.index + m[0].length);
    const u = unitAt(after);
    let rest = after.slice(u.length);
    let inches = 0;
    // "19 ft 2 in": the inches belong to the value.
    const inch = u.unit === 'ft' && b === null ? /^\s*(\d+(?:\.\d+)?)\s*in\b\.?/.exec(rest) : null;
    if (inch) {
      inches = Number(inch[1]);
      rest = rest.slice(inch[0].length);
    }
    const before = body.slice(0, m.index);
    const note = tidyNote(`${before} ${rest}`);
    // A number that is only part of a name ("8.8 cm KwK 43") is not a value when the entry links somewhere.
    if (!(links.length && !u.unit && before.trim())) {
      const value = b !== null ? { min: Math.min(a, b), max: Math.max(a, b) } : a + inches / 12;
      return { value, unit: u.unit, note, links };
    }
  }
  const paren = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(body);
  const value = tidyNote(paren ? paren[1]! : body);
  const note = paren ? paren[2]!.trim() : '';
  return { value, unit: null, note, links, ...(count !== undefined ? { count } : {}) };
}

/** Each list entry of a parameter, still with its markup (links, templates). */
export function rawEntries(param: string): string[] {
  return entries(param);
}

/** The plain text of each list entry of a parameter. */
export function entryTexts(param: string): string[] {
  return entries(param).map(stripMarkup).filter(Boolean);
}

/** One Read per list entry of a spec-box parameter. */
export function readEntries(param: string): Read[] {
  return entries(param).map(readEntry);
}
