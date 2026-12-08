import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CardCategory, CardType } from '../../../core/domain/types';
import { useRepos } from '../../repo-context';
import { invalidateTypes, useCardType } from '../../queries';
import { TYPE_ICONS, TYPE_ICON_NAMES, TypeIcon } from '../../icons';
import { SectionList } from './SectionList';
import { FieldList } from './FieldList';
import { FieldForm } from './FieldForm';
import { TileFigures } from './TileFigures';
import { TypePreview } from './TypePreview';
import type { FieldDef } from '../../../core/domain/types';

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

/** Sections on the left, the selected section's fields on the right. */
function TypeBody(props: { type: CardType }) {
  const { type } = props;
  const repos = useRepos();
  const [selected, setSelected] = useState<string | undefined>(type.groups[0]?.key);
  const [editing, setEditing] = useState<{ field: FieldDef | null } | null>(null);
  const sharing = useQuery({
    queryKey: ['types', 'sharing', type.key, type.groups.map((g) => g.key)],
    queryFn: async () => Object.fromEntries(await Promise.all(type.groups.map(async (g) => [g.key, await repos.typeEdit.typesUsingSection(g.key)] as const))),
  });
  const group = type.groups.find((g) => g.key === selected) ?? type.groups[0];
  const users = group ? (sharing.data?.[group.key] ?? []) : [];
  const others = users.filter((t) => t.key !== type.key).map((t) => t.name);
  const sharedWith = Object.fromEntries(Object.entries(sharing.data ?? {}).map(([k, ts]) => [k, ts.filter((t) => t.key !== type.key).map((t) => t.name)]));
  return (
    <div className="type-body">
      <SectionList type={type} selected={group?.key} onSelect={(k) => { setSelected(k); setEditing(null); }} sharedWith={sharedWith} />
      {group && (
        <div className="field-column">
          <FieldList key={group.key} type={type} group={group} usedBy={users.length ? users.map((t) => t.key) : [type.key]}
            onEdit={(field) => setEditing({ field })}
            heading={others.length
              ? <h2 className="panel-title" data-testid="section-shared-note">{group.label} — also on {others.join(', ')}</h2>
              : <h2 className="panel-title">{group.label} — only on {type.name}</h2>} />
          {editing && (
            <FieldForm key={editing.field?.id ?? `new-${group.key}`} groupKey={group.key} field={editing.field} onDone={() => setEditing(null)} />
          )}
        </div>
      )}
    </div>
  );
}

/** Settings → Card types › <Type>: the type editor (spec §6.1). */
export function TypeEditorPage() {
  const { key = '' } = useParams();
  const type = useCardType(key);
  const [tab, setTab] = useState<'fields' | 'preview'>('fields');
  return (
    <div className="settings type-editor">
      <p className="crumbs">
        <Link to="/settings">Settings</Link> › <Link to="/settings/types" data-testid="settings-types-crumb">Card types</Link>
        {type.data && <> › {type.data.name}</>}
      </p>
      {type.isError && <p className="empty-main">This card type doesn’t exist (it may have been deleted).</p>}
      {type.data && (
        <>
          <div className="type-title-row">
            <h1 className="library-title">{type.data.name}</h1>
            <div className="tabs" role="tablist">
              <button type="button" role="tab" className="btn btn-quiet" data-testid="type-tab-fields" aria-selected={tab === 'fields'} onClick={() => setTab('fields')}>Fields</button>
              <button type="button" role="tab" className="btn btn-quiet" data-testid="type-tab-preview" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}>Preview</button>
            </div>
          </div>
          <TypeHeader key={type.data.key} type={type.data} />
          <TileFigures type={type.data} />
          {tab === 'fields' ? <TypeBody key={`body-${type.data.key}`} type={type.data} /> : <TypePreview type={type.data} />}
        </>
      )}
    </div>
  );
}
