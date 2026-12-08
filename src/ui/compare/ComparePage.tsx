import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { buildComparison, filterRows } from '../../core/compare/build';
import { compareInput, loadCompareData, parseCompareIds } from '../../core/compare/load';
import { MAX_COMPARED } from '../../core/repo';
import { useUnitPrefs } from '../queries';
import { useRepos } from '../repo-context';
import { CompareTable } from './CompareTable';

type ViewOptions = { hideEmpty: boolean; differencesOnly: boolean };
const OPTIONS_KEY = 'armory.compare.options';
const DEFAULT_OPTIONS: ViewOptions = { hideEmpty: true, differencesOnly: false };

function readOptions(): ViewOptions {
  try {
    const v = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null') as Partial<ViewOptions> | null;
    return {
      hideEmpty: typeof v?.hideEmpty === 'boolean' ? v.hideEmpty : DEFAULT_OPTIONS.hideEmpty,
      differencesOnly: typeof v?.differencesOnly === 'boolean' ? v.differencesOnly : DEFAULT_OPTIONS.differencesOnly,
    };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

function useViewOptions(): [ViewOptions, (o: ViewOptions) => void] {
  const [options, setOptions] = useState(readOptions);
  return [options, (o) => {
    setOptions(o);
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
    } catch {
      // Remembering the choice is a convenience; the page works without it.
    }
  }];
}

/** Compares up to four cards: `#/compare?cards=a,b` (unsaved) or `#/compare/<id>` (saved). */
export function ComparePage() {
  const repos = useRepos();
  const navigate = useNavigate();
  const location = useLocation();
  const { id: savedId } = useParams();
  const [params] = useSearchParams();
  const units = useUnitPrefs();
  const [options, setOptions] = useViewOptions();

  const ids = useMemo(() => parseCompareIds(params.get('cards')), [params]);
  const data = useQuery({ queryKey: ['cards', 'compare', ids], queryFn: () => loadCompareData(repos, ids) }).data;
  const model = useMemo(() => (data ? filterRows(buildComparison(compareInput(data, units)), options) : null), [data, units, options]);
  const focusAdd = Boolean((location.state as { focusAdd?: boolean } | null)?.focusAdd);

  const setIds = (next: string[]) => {
    void navigate(`/compare?cards=${next.slice(0, MAX_COMPARED).join(',')}`, { replace: true });
  };
  const shown = data?.cards ?? [];

  return (
    <div className="compare-page" data-testid="compare-page" data-saved={savedId ? 'true' : undefined}>
      <header className="compare-toolbar">
        <h1 className="library-title">Compare</h1>
        <label className="toolbar-field">
          <input type="checkbox" data-testid="compare-hide-empty" checked={options.hideEmpty}
            onChange={(e) => setOptions({ ...options, hideEmpty: e.target.checked })} />
          {' '}Hide empty rows
        </label>
        <label className="toolbar-field">
          <input type="checkbox" data-testid="compare-differences" checked={options.differencesOnly}
            onChange={(e) => setOptions({ ...options, differencesOnly: e.target.checked })} />
          {' '}Differences only
        </label>
      </header>
      {data && shown.length < 2 && <p className="hint" data-testid="compare-empty-hint">Add a card to compare.</p>}
      {data && model && (
        <CompareTable data={data} model={model} focusAdd={focusAdd}
          onRemove={(id) => setIds(shown.map((c) => c.id).filter((x) => x !== id))}
          onAdd={(id) => setIds([...shown.map((c) => c.id), id])} />
      )}
    </div>
  );
}
