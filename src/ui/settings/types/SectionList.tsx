import { useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { COMMON_SECTIONS } from '../../../core/repo';
import type { CardType, FieldGroup } from '../../../core/domain/types';
import { useRepos } from '../../repo-context';
import { useEdit } from './useEdit';

const isCommon = (key: string) => (COMMON_SECTIONS as readonly string[]).includes(key);

/** The sections of a type, in order, with shared badges and section actions (spec §6.1). */
export function SectionList(props: {
  type: CardType;
  selected: string | undefined;
  onSelect: (key: string) => void;
  /** Names of the other types showing each section, by section key. */
  sharedWith: Record<string, string[]>;
}) {
  const { type } = props;
  const repos = useRepos();
  const { run, error } = useEdit();
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [renaming, setRenaming] = useState<FieldGroup | null>(null);
  const [renameLabel, setRenameLabel] = useState('');
  const [deleting, setDeleting] = useState<{ group: FieldGroup; cards: number } | null>(null);
  const deleted = useQuery({ queryKey: ['types', 'deletedSections', type.key], queryFn: () => repos.typeEdit.deletedSections(type.key) });
  const common = useQuery({ queryKey: ['types', 'commonSections'], queryFn: () => repos.typeEdit.commonSections() });
  const allowed = useQuery({ queryKey: ['types', 'sharedSectionsFor', type.key], queryFn: () => repos.typeEdit.sharedSectionsFor(type.key) });
  const detached = (common.data ?? []).filter((c) => (allowed.data ?? []).includes(c.key) && !type.groups.some((g) => g.key === c.key));

  const move = (g: FieldGroup, by: number) => {
    const at = type.groups.findIndex((x) => x.key === g.key);
    const to = at + by;
    if (to < 0 || to >= type.groups.length) return;
    void run(() => repos.typeEdit.moveSection(type.key, g.key, to));
  };
  const onKey = (g: FieldGroup) => (e: KeyboardEvent) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(g, e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  const add = async () => {
    const label = newLabel;
    const ok = await run(async () => props.onSelect((await repos.typeEdit.addSection(type.key, label)).key));
    if (ok) {
      setAdding(false);
      setNewLabel('');
    }
  };
  const rename = async () => {
    if (!renaming) return;
    if (await run(() => repos.typeEdit.renameSection(renaming.key, renameLabel))) setRenaming(null);
  };
  const askDelete = async (g: FieldGroup) => {
    const users = await repos.typeEdit.typesUsingSection(g.key);
    setDeleting({ group: g, cards: await repos.typeEdit.sectionUsage(g.key, users.map((t) => t.key)) });
  };

  return (
    <nav className="section-list" aria-label="Sections">
      <h2 className="panel-title">Sections</h2>
      <ul>
        {type.groups.map((g, i) => {
          const others = props.sharedWith[g.key] ?? [];
          const canDetach = !type.isBuiltin && isCommon(g.key);
          return (
            <li key={g.key} className="section-item" data-selected={props.selected === g.key}>
              <button type="button" className="section-pick" data-testid={`section-${g.key}`} aria-current={props.selected === g.key}
                onClick={() => props.onSelect(g.key)} onKeyDown={onKey(g)}>
                <span>{g.label}</span>
                {others.length > 0 && <span className="shared-badge" title={`Also on ${others.join(', ')}`}>shared</span>}
              </button>
              <span className="row-actions">
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`section-up-${g.key}`} aria-label={`Move ${g.label} up`}
                  disabled={i === 0} onClick={() => move(g, -1)}>↑</button>
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`section-down-${g.key}`} aria-label={`Move ${g.label} down`}
                  disabled={i === type.groups.length - 1} onClick={() => move(g, 1)}>↓</button>
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`rename-section-${g.key}`} aria-label={`Rename ${g.label}`}
                  onClick={() => { setRenaming(g); setRenameLabel(g.label); }}>✎</button>
                {canDetach && (
                  <button type="button" className="btn btn-quiet btn-icon" data-testid={`detach-section-${g.key}`} aria-label={`Remove ${g.label} from ${type.name}`}
                    title={`Remove from ${type.name} (it stays on other types)`} onClick={() => void run(() => repos.typeEdit.detachSection(type.key, g.key))}>−</button>
                )}
                {!g.isBuiltin && (
                  <button type="button" className="btn btn-quiet btn-icon btn-danger" data-testid={`delete-section-${g.key}`} aria-label={`Delete ${g.label}`}
                    onClick={() => void askDelete(g)}>🗑</button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {adding ? (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="input" data-testid="add-section-input" aria-label="New section name" autoFocus placeholder="Section name"
            value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!newLabel.trim()}>Add</button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="btn btn-quiet" data-testid="add-section" onClick={() => setAdding(true)}>+ Add section</button>
      )}
      {detached.length > 0 && (
        <select className="input attach-select" data-testid="attach-section" aria-label="Add a shared section back" value=""
          onChange={(e) => {
            const key = e.target.value;
            if (key) void run(() => repos.typeEdit.attachSection(type.key, key));
          }}>
          <option value="">Add a shared section back…</option>
          {detached.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      )}
      {(deleted.data ?? []).length > 0 && (
        <details className="deleted-list" data-testid="deleted-sections">
          <summary>Deleted sections ({deleted.data!.length})</summary>
          <ul>
            {deleted.data!.map((d) => (
              <li key={d.key}>
                <span>{d.label}</span>
                <button type="button" className="btn btn-quiet" data-testid={`restore-section-${d.key}`}
                  onClick={() => void run(() => repos.typeEdit.restoreSection(type.key, d.key))}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}

      {renaming && (
        <div className="overlay">
          <form className="dialog" role="dialog" aria-label="Rename section" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
            <h2 className="dialog-title">Rename section</h2>
            {(props.sharedWith[renaming.key] ?? []).length > 0 && (
              <p className="hint">This section is shared: the new name shows on {props.sharedWith[renaming.key]!.join(', ')} too.</p>
            )}
            <input className="input" data-testid="rename-section-input" aria-label="Section name" autoFocus value={renameLabel}
              onChange={(e) => setRenameLabel(e.target.value)} />
            {error && <p className="field-error" role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={!renameLabel.trim()}>Rename</button>
            </div>
          </form>
        </div>
      )}
      {deleting && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label="Delete section">
            <h2 className="dialog-title">Delete “{deleting.group.label}”?</h2>
            <p>
              {deleting.cards === 0
                ? 'No card has a value in this section.'
                : `${deleting.cards === 1 ? '1 card has' : `${deleting.cards.toLocaleString('en-US')} cards have`} values in this section.`}
              {' '}The section and its fields can be restored from “Deleted sections”, with their values.
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setDeleting(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-section"
                onClick={() => {
                  const g = deleting.group;
                  setDeleting(null);
                  void run(() => repos.typeEdit.deleteSection(type.key, g.key));
                }}>
                Delete section
              </button>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
