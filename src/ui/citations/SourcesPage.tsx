import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SOURCE_KINDS, type Source, type SourceInput, type SourceKind } from '../../core/repo';
import { useToast } from '../card/UndoToast';
import { useRepos } from '../repo-context';
import { ExternalLink } from '../ExternalLink';
import { invalidateSources, SOURCE_KIND_LABELS, sourceKeys, useSource } from './source-queries';

/** All live sources, searchable by title or author, with kind and how often each is used. */
export function SourcesPage() {
  const repos = useRepos();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: [...sourceKeys.all, 'list', q.trim()], queryFn: () => repos.sources.list(q.trim()) }).data;

  const create = async () => {
    const s = await repos.sources.create({ kind: 'book', title: 'Untitled source' });
    await invalidateSources(client);
    void navigate(`/sources/${s.id}`);
  };

  return (
    <div className="library sources-page">
      <header className="library-head">
        <h1 className="library-title">Sources</h1>
        <button type="button" className="btn" data-testid="source-create" onClick={() => void create()}>New source</button>
      </header>
      <div className="library-controls">
        <input className="input" data-testid="source-search" aria-label="Search sources" placeholder="Search by title or author"
          value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="library-scroll">
        {list && list.length === 0 && (
          <p className="empty-main">{q.trim() ? `No source matches “${q.trim()}”.` : 'No sources yet. Cite a field on any card to add one.'}</p>
        )}
        {list && list.length > 0 && (
          <table className="rows-table sources-table">
            <thead>
              <tr><th scope="col">Title</th><th scope="col">Author</th><th scope="col">Kind</th><th scope="col">Year</th><th scope="col">Used</th></tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} data-testid={`source-row-${s.id}`}>
                  <td><Link to={`/sources/${s.id}`}>{s.title}</Link></td>
                  <td>{s.author ?? ''}</td>
                  <td>{SOURCE_KIND_LABELS[s.kind]}</td>
                  <td>{s.year ?? ''}</td>
                  <td>{s.usage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

type TextKey = 'title' | 'author' | 'publisher' | 'url' | 'notes';

/** One text detail, saved when it loses focus. */
function DetailInput(props: { source: Source; field: TextKey | 'year'; label: string; onSave: (patch: Partial<SourceInput>) => Promise<void>; multiline?: boolean }) {
  const initial = props.field === 'year' ? (props.source.year?.toString() ?? '') : (props.source[props.field] ?? '');
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(initial), [initial]);
  const commit = async () => {
    if (text === initial) return;
    try {
      setError(null);
      if (props.field === 'year') {
        if (text.trim() && !/^-?\d{1,4}$/.test(text.trim())) throw new Error('Enter a year like 2003');
        await props.onSave({ year: text.trim() ? Number(text.trim()) : null });
      } else {
        await props.onSave({ [props.field]: text });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const common = {
    className: 'input', id: `source-${props.field}`, value: text, 'aria-label': props.label,
    onChange: (e: { target: { value: string } }) => setText(e.target.value), onBlur: () => void commit(),
  };
  return (
    <div className="field-row">
      <label className="field-row-label" htmlFor={`source-${props.field}`}>{props.label}</label>
      <div>
        {props.multiline ? <textarea rows={3} {...common} /> : <input {...common} />}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </div>
  );
}

function CitedByList(props: { id: string }) {
  const repos = useRepos();
  const rows = useQuery({ queryKey: [...sourceKeys.all, 'citedBy', props.id], queryFn: () => repos.sources.citedBy(props.id) }).data;
  return (
    <section className="section" aria-labelledby="cited-by-title">
      <h2 className="section-head static" id="cited-by-title">Cited by</h2>
      <ul className="card-links cited-by" data-testid="source-cited-by">
        {rows?.length === 0 && <li className="hint">Not cited anywhere yet.</li>}
        {rows?.map((r, i) => (
          <li key={`${r.cardId}-${r.path}-${r.rowKey ?? ''}-${i}`}>
            <Link to={`/card/${r.cardId}`}>{r.cardName}</Link>
            {' — '}
            {r.location === 'text' ? `in ${r.label}` : r.location === 'image' ? `image: ${r.label}` : r.label}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A source's details, where it is cited, and delete (with a warning about its citations). */
export function SourcePage() {
  const { id = '' } = useParams();
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const source = useSource(id);
  const [confirming, setConfirming] = useState<number | null>(null);

  if (source.isPending) return null;
  const s = source.data;
  if (!s) return <p className="empty-main">This source no longer exists.</p>;

  const save = async (patch: Partial<SourceInput>) => {
    await repos.sources.update(s.id, patch);
    await invalidateSources(client);
  };
  const askDelete = async () => setConfirming(await repos.sources.usage(s.id));
  const remove = async () => {
    setConfirming(null);
    await repos.sources.remove(s.id);
    await invalidateSources(client);
    void navigate('/sources');
    toast.show({
      message: `Deleted “${s.title}”.`,
      actionLabel: 'Undo',
      onAction: async () => {
        await repos.sources.restore(s.id);
        await invalidateSources(client);
        void navigate(`/sources/${s.id}`);
      },
    });
  };
  const restore = async () => {
    await repos.sources.restore(s.id);
    await invalidateSources(client);
  };

  return (
    <div className="library source-page">
      <header className="library-head">
        <h1 className="library-title">{s.title}</h1>
        <div className="card-tools">
          <Link className="btn btn-quiet" to="/sources">All sources</Link>
          {s.url && /^https?:\/\//i.test(s.url) && <ExternalLink className="btn btn-quiet" href={s.url}>Open web address</ExternalLink>}
          {s.deleted
            ? <button type="button" className="btn" data-testid="source-restore" onClick={() => void restore()}>Restore</button>
            : <button type="button" className="btn btn-quiet btn-danger" data-testid="source-delete" onClick={() => void askDelete()}>Delete source</button>}
        </div>
      </header>
      {s.deleted && <p className="cap-notice" role="status">This source is in the Trash; citations to it show “Deleted source”.</p>}
      {confirming !== null && (
        <div role="dialog" aria-label="Delete source" className="graph-confirm">
          <p>
            {confirming > 0
              ? `Cited ${confirming === 1 ? 'once' : `${confirming} times`}; those citations will show “Deleted source”.`
              : 'This source is not cited anywhere.'}
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setConfirming(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" data-testid="confirm-delete-source" onClick={() => void remove()}>Delete source</button>
          </div>
        </div>
      )}
      <div className="library-scroll">
        <section className="section source-details" aria-label="Details">
          <div className="section-body">
            <div className="field-row">
              <label className="field-row-label" htmlFor="source-kind">Kind</label>
              <div>
                <select className="input" id="source-kind" aria-label="Kind" value={s.kind}
                  onChange={(e) => void save({ kind: e.target.value as SourceKind })}>
                  {SOURCE_KINDS.map((k) => <option key={k} value={k}>{SOURCE_KIND_LABELS[k]}</option>)}
                </select>
              </div>
            </div>
            <DetailInput source={s} field="title" label="Title" onSave={save} />
            <DetailInput source={s} field="author" label="Author" onSave={save} />
            <DetailInput source={s} field="publisher" label="Publisher" onSave={save} />
            <DetailInput source={s} field="year" label="Year" onSave={save} />
            <DetailInput source={s} field="url" label="Web address" onSave={save} />
            <DetailInput source={s} field="notes" label="Notes" onSave={save} multiline />
          </div>
        </section>
        <CitedByList id={s.id} />
      </div>
    </div>
  );
}
