import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Condition, LibraryQuery } from '../../../core/search/query-types';
import { formatQuantity } from '../../../core/units/format';
import { useCardTypes, useChoiceLabels, useCollections, useIndexedPaths, useTags, useUnitPrefs } from '../../queries';
import { displayUnit, unitSpec, type UnitPrefs } from '../../../core/units/prefs';
import { useRepos } from '../../repo-context';
import { FILTER_MENU, filterIdOf, type FilterId } from './definitions';
import { FilterEditor } from './FilterEditor';

type Ctx = {
  labels: Record<string, Record<string, string>>;
  types: Record<string, string>;
  tags: Record<string, string>;
  collections: Record<string, string>;
  cards: Record<string, string>;
  paths: Record<string, { label: string; unit?: string; list?: string }>;
  units: UnitPrefs;
};

const join = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join(', ')} +${xs.length - 3}` : xs.join(', '));

function range(min: number | undefined, max: number | undefined, unit: string): string {
  const f = (v: number) => formatQuantity(v, unit);
  if (min !== undefined && max !== undefined) return `${f(min)} – ${f(max)}`;
  return min !== undefined ? `≥ ${f(min)}` : `≤ ${f(max!)}`;
}

/** Plain-language label for a filter chip. */
export function summarize(c: Condition, ctx: Ctx): string {
  const id = filterIdOf(c);
  const choiceLabel = (list: string | undefined, k: string) =>
    (list && ctx.labels[list]?.[k]) ?? Object.values(ctx.labels).find((m) => m[k])?.[k] ?? k;
  switch (c.kind) {
    case 'type': return `Type: ${join(c.anyOf.map((k) => ctx.types[k] ?? k))}`;
    case 'category': return c.anyOf.includes('reference') ? 'Reference cards' : 'Vehicles';
    case 'inService': return `In service ${c.from}–${c.to}${c.includePrototypes ? ' (with prototypes)' : ''}`;
    case 'tag': return `Tag: ${join(c.anyOf.map((k) => ctx.tags[k] ?? 'deleted tag'))}`;
    case 'collection': return `Collection: ${join(c.anyOf.map((k) => ctx.collections[k] ?? 'deleted collection'))}`;
    case 'text': return `Words: “${c.query}”`;
    case 'choice': {
      const name = { nation: 'Nation', operator: 'Operator', family: 'Family', role: 'Role', era: 'Era', gunType: 'Gun type' }[id as string]
        ?? ctx.paths[c.paths[0] ?? '']?.label ?? 'Field';
      const list = ctx.paths[c.paths[0] ?? '']?.list;
      return `${name}: ${join(c.anyOf.map((k) => choiceLabel(list, k)))}`;
    }
    case 'number': {
      const name = id === 'caliber' ? 'Main gun caliber' : id === 'speed' ? 'Top speed' : ctx.paths[c.paths[0] ?? '']?.label ?? 'Field';
      const unit = id === 'caliber' ? displayUnit(unitSpec('mm'), ctx.units) : id === 'speed' ? displayUnit(unitSpec('km_h'), ctx.units)
        : ctx.paths[c.paths[0] ?? '']?.unit ?? 'count';
      return `${name} ${range(c.min, c.max, unit)}`;
    }
    case 'ref': {
      const name = id === 'gun' ? 'Gun' : ctx.paths[c.paths[0] ?? '']?.label ?? 'Linked card';
      return `${name}: ${join(c.anyOf.map((k) => ctx.cards[k] ?? '…'))}`;
    }
    case 'date': {
      const y = (v: number | undefined) => (v === undefined ? '…' : String(Math.floor(v / 10000)));
      return `${ctx.paths[c.paths[0] ?? '']?.label ?? 'Date'} ${y(c.from)}–${y(c.to)}`;
    }
    case 'row': {
      if (c.rows === 'armor') {
        const zone = c.where.find((w) => w.kind === 'choice');
        const n = c.where.find((w) => w.kind === 'number');
        const z = zone && zone.kind === 'choice' ? choiceLabel('armor_zones', zone.anyOf[0] ?? '') : 'Any zone';
        const m = n && n.kind === 'number' && n.paths[0] === 'thickness' ? 'physical' : 'effective';
        return `Armor (${z}, ${m}) ${n && n.kind === 'number' ? range(n.min, n.max, displayUnit(unitSpec('mm'), ctx.units)) : ''}`.trim();
      }
      if (c.rows === 'engagements') {
        const parts: string[] = [];
        for (const w of c.where) {
          if (w.kind === 'ref') parts.push(join(w.anyOf.map((k) => ctx.cards[k] ?? '…')));
          if (w.kind === 'choice') parts.push(join(w.anyOf.map((k) => choiceLabel('outcomes', k))));
        }
        return `Fought: ${parts.join(' · ')}`;
      }
      return 'Row condition';
    }
  }
}

function refIds(conditions: Condition[]): string[] {
  const out: string[] = [];
  for (const c of conditions) {
    if (c.kind === 'ref') out.push(...c.anyOf);
    if (c.kind === 'row') out.push(...refIds(c.where));
  }
  return out;
}

/** Filter chips, "Add filter" menu and the editor popover. Edits replace the query in the URL. */
export function FilterBar(props: { query: LibraryQuery; onChange: (q: LibraryQuery) => void; types: string[] }) {
  const repos = useRepos();
  const { query, onChange } = props;
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<{ id: FilterId; index: number | null } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const cardTypes = useCardTypes().data ?? [];
  const tags = useTags().data ?? [];
  const collections = useCollections().data ?? [];
  const paths = useIndexedPaths(props.types).data ?? [];
  const units = useUnitPrefs();
  const labels = useChoiceLabels(['nations', 'families', 'eras', 'gun_types', 'armor_zones', 'outcomes', ...props.types.map((t) => `roles_${t}`)]).data ?? {};
  const ids = refIds(query.conditions);
  const cards = useQuery({
    queryKey: ['cards', 'names', ids],
    queryFn: async () => Object.fromEntries(
      (await Promise.all(ids.map((id) => repos.cards.get(id, { includeDeleted: true })))).filter((c) => c).map((c) => [c!.id, c!.name]),
    ),
    enabled: ids.length > 0,
  }).data ?? {};
  const ctx: Ctx = {
    labels,
    types: Object.fromEntries(cardTypes.map((t) => [t.key, t.name])),
    tags: Object.fromEntries(tags.map((t) => [t.id, t.name])),
    collections: Object.fromEntries(collections.map((c) => [c.id, c.name])),
    cards,
    paths: Object.fromEntries(paths.map((p) => [p.path, {
      label: p.label,
      ...(p.unit ? { unit: displayUnit({ quantity: p.quantity ?? 'count', unit: p.unit }, units) } : {}),
      ...(p.list ? { list: p.list } : {}),
    }])),
    units,
  };

  // An open editor refers to a chip by position; if the filters change underneath it, close it.
  const conditionsKey = JSON.stringify(query.conditions);
  useEffect(() => {
    setEditing(null);
  }, [conditionsKey]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const apply = (c: Condition) => {
    const conditions = [...query.conditions];
    if (editing?.index !== null && editing?.index !== undefined) conditions[editing.index] = c;
    else conditions.push(c);
    onChange({ ...query, conditions });
    setEditing(null);
  };

  return (
    <div className="filter-bar" ref={ref}>
      {query.conditions.map((c, i) => (
        <span key={i} className="filter-chip" data-testid={`filter-chip-${i}`}>
          <button type="button" className="chip-body" onClick={() => setEditing({ id: filterIdOf(c), index: i })}>{summarize(c, ctx)}</button>
          <button type="button" className="chip-x" data-testid={`remove-filter-${i}`} aria-label={`Remove filter: ${summarize(c, ctx)}`}
            onClick={() => onChange({ ...query, conditions: query.conditions.filter((_, j) => j !== i) })}>×</button>
        </span>
      ))}
      <span className="popover-anchor">
        <button type="button" className="btn btn-quiet" data-testid="add-filter" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          + Add filter
        </button>
        {menu && (
          <div className="popover menu" role="menu">
            {FILTER_MENU.map((f) => (
              <button key={f.id} type="button" role="menuitem" className="menu-item" data-testid={`add-filter-${f.id}`}
                onClick={() => { setMenu(false); setEditing({ id: f.id, index: null }); }}>
                {f.label}
              </button>
            ))}
          </div>
        )}
        {editing && (
          <FilterEditor
            key={`${editing.id}:${editing.index ?? 'new'}`}
            id={editing.id}
            {...(editing.index !== null && query.conditions[editing.index] ? { initial: query.conditions[editing.index] } : {})}
            types={props.types}
            onApply={apply}
            onCancel={() => setEditing(null)}
          />
        )}
      </span>
      {query.conditions.length > 0 && (
        <button type="button" className="btn btn-quiet" data-testid="clear-filters" onClick={() => onChange({ ...query, conditions: [] })}>
          Clear all
        </button>
      )}
    </div>
  );
}
