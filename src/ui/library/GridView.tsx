import { Link } from 'react-router';
import type { LibraryItem } from '../../core/search/query-types';
import { formatQuantity } from '../../core/units/format';
import { TypeIcon } from '../icons';
import { useCardTypes, useChoiceLabels, useIndexedPaths, useUnitPrefs } from '../queries';
import { displayUnit, unitSpec, type UnitPrefs } from '../../core/units/prefs';
import type { CardTypeSummary } from '../../core/domain/types';
import type { IndexedPath } from '../../core/repo';
import { TILE_LABELS, TILE_PRECISION, tilePaths } from '../../core/library/tiles';
import { formatDateBounds, formatValue, serviceYears, yearOf, type LabelMaps } from './format';
import { ShowMore, useIncremental } from './incremental';

const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** A tile's figures (spec §9.2): the type's tile fields, formatted like table cells. */
function tileFigures(
  item: LibraryItem, type: CardTypeSummary | undefined, meta: Map<string, IndexedPath>, labels: LabelMaps, units: UnitPrefs,
): { label: string; value: string }[] {
  if (!type) return [];
  const v = item.values;
  const out: { label: string; value: string }[] = [];
  for (const path of tilePaths(type)) {
    let value: string | null;
    if (path === '$keyArmor') {
      const n = num(v.$keyArmor);
      value = n === null ? null : formatQuantity(n, displayUnit(unitSpec('mm'), units), TILE_PRECISION.$keyArmor);
    } else if (path === '$dates') {
      const a = num(v.start);
      const b = num(v.end);
      value = a ? `${formatDateBounds(a, num(v['start#end']))}${b ? ` – ${formatDateBounds(b, num(v['end#end']))}` : ''}` : null;
    } else {
      const m = meta.get(path);
      const n = num(v[path]);
      value = m?.kind === 'number' && m.unit && n !== null && TILE_PRECISION[path] !== undefined
        ? formatQuantity(n, displayUnit({ quantity: m.quantity ?? 'count', unit: m.unit }, units), TILE_PRECISION[path])
        : formatValue(m, item, path, labels, units, item.typeKey) || null;
    }
    if (value) out.push({ label: TILE_LABELS[path] ?? meta.get(path)?.label.split(' › ').pop() ?? path, value });
  }
  return out;
}

export function GridView(props: { items: LibraryItem[]; viewKey: string }) {
  const types = useCardTypes().data ?? [];
  const shownKeys = [...new Set(props.items.map((i) => i.typeKey))].sort();
  const paths = useIndexedPaths(shownKeys).data ?? [];
  const meta = new Map(paths.map((p) => [p.path, p]));
  const tileLists = paths.filter((p) => p.kind === 'choice' && p.list && types.some((t) => tilePaths(t).includes(p.path))).map((p) => p.list!);
  const labels = useChoiceLabels([...new Set(['nations', ...shownKeys.map((k) => `roles_${k}`), ...tileLists])]).data ?? {};
  const units = useUnitPrefs();
  const { shown, more, sentinel } = useIncremental(props.items.length, props.viewKey);
  return (
    <>
      <ul className="grid-view">
        {props.items.slice(0, shown).map((item) => {
          const type = types.find((t) => t.key === item.typeKey);
          const role = typeof item.values.role === 'string' ? labels[`roles_${item.typeKey}`]?.[item.values.role] : undefined;
          const nation = typeof item.values.nations === 'string' ? labels.nations?.[item.values.nations] : undefined;
          const years = item.typeKey === 'conflict' ? '' : serviceYears(item);
          return (
            <li key={item.id}>
              <Link to={`/card/${item.id}`} className="tile" data-testid={`grid-card-${item.id}`}>
                <span className="tile-top">
                  <span className="tile-type"><TypeIcon icon={type?.icon ?? ''} />{role ?? type?.name}</span>
                  {item.isSample && <span className="badge">Sample</span>}
                </span>
                {item.cover && <img className="tile-cover" data-testid={`tile-cover-${item.id}`} src={item.cover.thumb} alt="" loading="lazy" />}
                <span className="tile-name">{item.name}</span>
                <span className="tile-meta">
                  {nation && <span>{nation}</span>}
                  {years && <span>{years}</span>}
                  {!years && yearOf(item.values.service_entry) === null && !nation && <span className="tile-dim">No details yet</span>}
                </span>
                <span className="tile-specs">
                  {tileFigures(item, types.find((t) => t.key === item.typeKey), meta, labels, units).map((s) => (
                    <span key={s.label} className="spec"><span className="spec-label">{s.label}</span><span className="spec-value">{s.value}</span></span>
                  ))}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <ShowMore shown={shown} total={props.items.length} more={more} sentinel={sentinel} />
    </>
  );
}
