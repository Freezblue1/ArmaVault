import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { CardCategory, CardType } from '../../../core/domain/types';
import { useRepos } from '../../repo-context';
import { invalidateTypes, useCardType } from '../../queries';
import { TYPE_ICONS, TYPE_ICON_NAMES, TypeIcon } from '../../icons';

/** A text box that saves when it loses focus (or on Enter), if its value changed. */
function CommitInput(props: { value: string; testId: string; label: string; onCommit: (v: string) => Promise<void> }) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  const commit = () => {
    if (draft.trim() === props.value) return;
    void props.onCommit(draft).catch(() => setDraft(props.value));
  };
  return (
    <input className="input" data-testid={props.testId} aria-label={props.label} value={draft}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
  );
}

/** Name, plural, icon and kind of a type, plus delete for owner-made ones (spec §6.1, §6.3). */
function TypeHeader(props: { type: CardType }) {
  const { type } = props;
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const update = async (patch: { name?: string; namePlural?: string; icon?: string; category?: CardCategory }) => {
    setError(null);
    try {
      await repos.typeEdit.updateType(type.key, patch);
      await invalidateTypes(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };
  const remove = async () => {
    setConfirming(false);
    setDeleteError(null);
    try {
      await repos.typeEdit.deleteType(type.key);
      await invalidateTypes(client);
      void navigate('/settings/types');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="type-header" aria-label="Type">
      <label className="form-field"><span>Name</span>
        <CommitInput value={type.name} testId="type-name" label="Name" onCommit={(name) => update({ name })} />
      </label>
      <label className="form-field"><span>Plural</span>
        <CommitInput value={type.namePlural} testId="type-plural" label="Plural" onCommit={(namePlural) => update({ namePlural })} />
      </label>
      <label className="form-field"><span>Icon</span>
        <span className="icon-select">
          <TypeIcon icon={type.icon} />
          <select className="input" data-testid="type-icon" value={type.icon} onChange={(e) => void update({ icon: e.target.value }).catch(() => undefined)}>
            {TYPE_ICONS.map((i) => <option key={i} value={i}>{TYPE_ICON_NAMES[i]}</option>)}
          </select>
        </span>
      </label>
      <fieldset className="form-field"><legend>Kind</legend>
        <span className="radio-row">
          {(['vehicle', 'reference'] as const).map((c) => (
            <label key={c} className="check-row">
              <input type="radio" name="type-category" data-testid={`type-category-${c}`} checked={type.category === c}
                onChange={() => void update({ category: c }).catch(() => undefined)} />
              {c === 'vehicle' ? 'Vehicle' : 'Reference'}
            </label>
          ))}
        </span>
      </fieldset>
      {!type.isBuiltin && (
        <button type="button" className="btn btn-quiet btn-danger" data-testid="delete-type" onClick={() => setConfirming(true)}>Delete type</button>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      {deleteError && <p className="field-error" role="alert" data-testid="type-delete-error">{deleteError}</p>}
      {confirming && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label="Delete card type">
            <h2 className="dialog-title">Delete “{type.name}”?</h2>
            <p>The type, its own sections and its roles list are removed. Sections shared with other types are not touched.</p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-type" onClick={() => void remove()}>Delete type</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Settings → Card types › <Type>: the type editor (spec §6.1). `children` hosts the section and field panels. */
export function TypeEditorPage(props: { children?: (type: CardType) => ReactNode }) {
  const { key = '' } = useParams();
  const type = useCardType(key);
  return (
    <div className="settings type-editor">
      <p className="crumbs">
        <Link to="/settings">Settings</Link> › <Link to="/settings/types" data-testid="settings-types-crumb">Card types</Link>
        {type.data && <> › {type.data.name}</>}
      </p>
      {type.isError && <p className="empty-main">This card type doesn’t exist (it may have been deleted).</p>}
      {type.data && (
        <>
          <h1 className="library-title">{type.data.name}</h1>
          <TypeHeader key={type.data.key} type={type.data} />
          {props.children?.(type.data)}
        </>
      )}
    </div>
  );
}
