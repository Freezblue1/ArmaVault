import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { buildComparison, filterRows } from '../../core/compare/build';
import { compareInput, loadCompareData, parseCompareIds } from '../../core/compare/load';
import { MAX_COMPARED } from '../../core/repo';
import { invalidateOrganize, useUnitPrefs } from '../queries';
import { ViewActions } from '../library/ViewActions';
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

/** "Save comparison": asks for a name inline; Enter or leaving the box saves, Escape cancels. */
function SaveComparison(props: { onSave: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const commit = async () => {
    const clean = name.trim();
    setOpen(false);
    setName('');
    if (!clean) return;
    try {
      await props.onSave(clean);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  if (open) {
    return (
      <input className="input smart-input" autoFocus data-testid="compare-save-name" aria-label="Comparison name" placeholder="Name this comparison"
        value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void commit();
          if (e.key === 'Escape') setOpen(false);
        }} />
    );
  }
  return (
    <>
      <button type="button" className="btn btn-quiet" data-testid="compare-save" onClick={() => { setError(null); setOpen(true); }}>Save comparison</button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </>
  );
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

  const client = useQueryClient();
  const saved = useQuery({
    queryKey: ['organize', 'comparisons', 'one', savedId],
    queryFn: () => repos.comparisons.get(savedId!),
    enabled: Boolean(savedId),
  });
  const savedIds = saved.data?.cardIds;
  const ids = useMemo(() => (savedId ? savedIds ?? [] : parseCompareIds(params.get('cards'))), [savedId, savedIds, params]);
  // The previous columns stay on screen while a changed set loads, so the table does not blink.
  const data = useQuery({ queryKey: ['cards', 'compare', ids], queryFn: () => loadCompareData(repos, ids), placeholderData: keepPreviousData }).data;
  const model = useMemo(() => (data ? filterRows(buildComparison(compareInput(data, units)), options) : null), [data, units, options]);
  const focusAdd = Boolean((location.state as { focusAdd?: boolean } | null)?.focusAdd);

  const setIds = (next: string[]) => {
    const kept = next.slice(0, MAX_COMPARED);
    if (!savedId) {
      void navigate(`/compare?cards=${kept.join(',')}`, { replace: true });
      return;
    }
    if (!kept.length) return;
    void repos.comparisons.setCards(savedId, kept).then(() => invalidateOrganize(client));
  };
  const save = async (name: string) => {
    const created = await repos.comparisons.create(name, shownIds);
    // Switch to the saved address first, so the page never lags behind its new sidebar entry.
    void navigate(`/compare/${created.id}`, { replace: true });
    await invalidateOrganize(client);
  };
  const shown = data?.cards ?? [];
  const shownIds = shown.map((c) => c.id);

  if (savedId && saved.isSuccess && !saved.data) {
    return <div className="compare-page" data-testid="compare-page"><p className="hint" data-testid="compare-deleted">This comparison was deleted.</p></div>;
  }

  return (
    <div className="compare-page" data-testid="compare-page" data-saved={savedId ? 'true' : undefined}>
      <header className="compare-toolbar">
        <h1 className="library-title">{saved.data?.name ?? 'Compare'}</h1>
        {savedId && saved.data ? (
          <ViewActions name={saved.data.name} what="comparison"
            onRename={async (n) => { await repos.comparisons.rename(savedId, n); await invalidateOrganize(client); }}
            onDelete={async () => {
              await repos.comparisons.remove(savedId);
              void navigate('/');
              // Only the sidebar list: refreshing this page's own query would flash "deleted" while leaving.
              await client.invalidateQueries({ queryKey: ['organize', 'comparisons'], exact: true });
            }} />
        ) : (
          shownIds.length > 0 && <SaveComparison onSave={save} />
        )}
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
        <CompareTable data={data} model={model} focusAdd={focusAdd} keepLast={Boolean(savedId)}
          onRemove={(id) => setIds(shownIds.filter((x) => x !== id))}
          onAdd={(id) => setIds([...shownIds, id])} />
      )}
    </div>
  );
}
