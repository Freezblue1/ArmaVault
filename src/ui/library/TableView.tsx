import { Link } from 'react-router';
import type { IndexedPath } from '../../core/repo';
import type { LibraryItem, SortSpec } from '../../core/search/query-types';
import { TypeIcon } from '../icons';
import { useCardTypes, useChoiceLabels, useUnitSystem } from '../queries';
import { formatValue } from './format';
import { ShowMore, useIncremental } from './incremental';

export const DEFAULT_COLUMNS = ['nations', 'role', 'service_entry', 'retirement', 'main_guns.gun>caliber', 'max_speed'];

/** Next sort when a column header is clicked: ascending → descending → back to name. */
export function nextSort(current: SortSpec, path: string): SortSpec {
  if (current.path !== path) return { path, dir: 'asc' };
  if (current.dir === 'asc') return { path, dir: 'desc' };
  return { path: '$name', dir: 'asc' };
}

export function TableView(props: {
  items: LibraryItem[];
  columns: string[];
  paths: IndexedPath[];
  sort: SortSpec;
  onSort: (s: SortSpec) => void;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[]) => void;
  viewKey: string;
}) {
  const types = useCardTypes().data ?? [];
  const system = useUnitSystem();
  const metaOf = (path: string) => props.paths.find((p) => p.path === path);
  const listKeys = [...new Set(props.columns.map((c) => metaOf(c)?.list).filter((l): l is string => !!l)
    .flatMap((l) => (l.startsWith('roles_') ? ['roles_tank', 'roles_aircraft', 'roles_gun', 'roles_engine', 'roles_conflict'] : [l])))];
  const labels = useChoiceLabels(listKeys).data ?? {};
  const { shown, more, sentinel } = useIncremental(props.items.length, props.viewKey);
  const visible = props.items.slice(0, shown);
  const allSelected = visible.length > 0 && visible.every((i) => props.selected.has(i.id));

  const header = (path: string, label: string) => {
    const active = props.sort.path === path;
    return (
      <th key={path} scope="col" aria-sort={active ? (props.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className="th-sort" data-testid={`sort-${path}`} onClick={() => props.onSort(nextSort(props.sort, path))}>
          {label}{active ? (props.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
        </button>
      </th>
    );
  };

  return (
    <>
      <div className="rows-wrap">
        <table className="rows-table library-table" data-testid="library-table">
          <thead>
            <tr>
              <th scope="col">
                <input type="checkbox" aria-label="Select all shown" checked={allSelected}
                  onChange={() => props.onToggleAll(visible.map((i) => i.id))} />
              </th>
              {header('$name', 'Name')}
              {header('$type', 'Type')}
              {props.columns.map((c) => header(c, metaOf(c)?.label ?? c))}
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const type = types.find((t) => t.key === item.typeKey);
              return (
                <tr key={item.id} data-testid={`row-${item.id}`} aria-selected={props.selected.has(item.id)}>
                  <td className="row-tools">
                    <input type="checkbox" aria-label={`Select ${item.name}`} data-testid={`select-${item.id}`}
                      checked={props.selected.has(item.id)} onChange={() => props.onToggle(item.id)} />
                  </td>
                  <td className="cell-name"><Link to={`/card/${item.id}`}>{item.name}</Link></td>
                  <td><span className="tile-type"><TypeIcon icon={type?.icon ?? ''} />{type?.name}</span></td>
                  {props.columns.map((c) => <td key={c}>{formatValue(metaOf(c), item, c, labels, system, item.typeKey)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ShowMore shown={shown} total={props.items.length} more={more} sentinel={sentinel} />
    </>
  );
}
