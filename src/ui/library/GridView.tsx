import { Link } from 'react-router';
import type { LibraryItem } from '../../core/search/query-types';
import { formatQuantity } from '../../core/units/format';
import { TypeIcon } from '../icons';
import { useCardTypes, useChoiceLabels, useUnitPrefs } from '../queries';
import { displayUnit, unitSpec, type UnitPrefs } from '../../core/units/prefs';
import { formatDateBounds, serviceYears, yearOf } from './format';
import { ShowMore, useIncremental } from './incremental';

const num = (v: unknown) => (typeof v === 'number' ? v : null);
/** Up to three key figures per card type (Phase 2 design §8). */
function keySpecs(item: LibraryItem, units: UnitPrefs): { label: string; value: string }[] {
  const v = item.values;
  const q = (x: unknown, metric: string, precision?: number) => {
    const n = num(x);
    return n === null ? null : formatQuantity(n, displayUnit(unitSpec(metric), units), precision);
  };
  const specs: [string, string | null][] = (() => {
    switch (item.typeKey) {
      case 'tank':
        return [['Main gun', q(v['main_guns.gun>caliber'], 'mm')], ['Front armor', q(v.$keyArmor, 'mm', 0)], ['Weight', q(v.combat_weight, 't')]];
      case 'aircraft':
        return [['Max speed', q(v.max_speed, 'km_h', 0)], ['Largest gun', q(v['guns.gun>caliber'], 'mm')], ['Ceiling', q(v.ceiling, 'm', 0)]];
      case 'gun':
        return [['Caliber', q(v.caliber, 'mm')]];
      case 'engine':
        return [['Power', q(v.power, 'hp_metric', 0)], ['Thrust', q(v.thrust_dry, 'kN')]];
      case 'conflict': {
        const a = num(v.start);
        const b = num(v.end);
        return [['Dates', a ? `${formatDateBounds(a, num(v['start#end']))}${b ? ` – ${formatDateBounds(b, num(v['end#end']))}` : ''}` : null]];
      }
      default:
        return [];
    }
  })();
  return specs.filter((s): s is [string, string] => s[1] !== null).map(([label, value]) => ({ label, value }));
}

export function GridView(props: { items: LibraryItem[]; viewKey: string }) {
  const types = useCardTypes().data ?? [];
  const labels = useChoiceLabels(['nations', 'roles_tank', 'roles_aircraft', 'roles_gun', 'roles_engine', 'roles_conflict']).data ?? {};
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
                  {keySpecs(item, units).map((s) => (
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
