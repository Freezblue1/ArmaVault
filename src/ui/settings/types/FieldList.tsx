import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  isNumberConfig, isRowsConfig, type CardType, type ChoiceConfig, type FieldDef, type FieldGroup, type ReferenceConfig,
} from '../../../core/domain/types';
import { useRepos } from '../../repo-context';
import { useCardTypes } from '../../queries';
import { useEdit } from './useEdit';

/** "Number · speed", "Choice · Manufacturers", "Link · Gun", "Table · 4 columns" (spec §7.1). */
export function kindSummary(f: Pick<FieldDef, 'kind' | 'config'>, listName: (key: string) => string, typeName: (key: string) => string): string {
  switch (f.kind) {
    case 'number':
    case 'range':
      return `${f.kind === 'number' ? 'Number' : 'Range'}${isNumberConfig(f.config) ? ` · ${f.config.quantity.replace(/_/g, ' ')}` : ''}`;
    case 'choice': {
      const c = f.config as ChoiceConfig;
      return `Choice · ${c.listByType === 'roles' ? 'Roles' : listName(c.list ?? '')}${c.multi ? ' (several)' : ''}`;
    }
    case 'reference': {
      const c = f.config as ReferenceConfig;
      return `Link · ${(c.targetTypes ?? []).map(typeName).join(', ')}${c.multi ? ' (several)' : ''}`;
    }
    case 'rows': {
      const n = isRowsConfig(f.config) ? f.config.columns.length : 0;
      return `Table · ${n} ${n === 1 ? 'column' : 'columns'}`;
    }
    case 'text': return (f.config as { multi?: boolean }).multi ? 'Text (several)' : 'Text';
    case 'rich_text': return 'Long text';
    case 'date': return 'Date';
    case 'computed': return 'Calculated';
  }
}

/** The fields of one section, with hide, reorder, delete and restore (spec §7.1). */
export function FieldList(props: {
  type: CardType;
  group: FieldGroup;
  /** Keys of every type showing this section (for value counts). */
  usedBy: string[];
  /** Opens the field form; Task 8 fills it in. */
  onEdit?: (field: FieldDef | null) => void;
  heading: ReactNode;
}) {
  const { group } = props;
  const repos = useRepos();
  const { run, error } = useEdit();
  const types = useCardTypes().data ?? [];
  const lists = useQuery({ queryKey: ['choices', 'lists'], queryFn: () => repos.choices.lists() });
  const deleted = useQuery({ queryKey: ['types', 'deletedFields', group.key], queryFn: () => repos.typeEdit.deletedFields(group.key) });
  const [deleting, setDeleting] = useState<{ field: FieldDef; cards: number } | null>(null);
  const listName = (k: string) => lists.data?.find((l) => l.key === k)?.name ?? k;
  const typeName = (k: string) => types.find((t) => t.key === k)?.name ?? k;

  const move = (f: FieldDef, by: number) => {
    const at = group.fields.findIndex((x) => x.id === f.id);
    const to = at + by;
    if (to < 0 || to >= group.fields.length) return;
    void run(() => repos.typeEdit.moveField(f.id, to));
  };
  const onKey = (f: FieldDef) => (e: KeyboardEvent) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(f, e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  const askDelete = async (f: FieldDef) => setDeleting({ field: f, cards: await repos.typeEdit.fieldUsage(f.key, props.usedBy) });

  return (
    <section className="field-panel" aria-label={`Fields of ${group.label}`}>
      {props.heading}
      <ul className="field-list">
        {group.fields.map((f, i) => (
          <li key={f.id} className="field-row" data-testid={`field-row-${f.key}`} data-hidden={f.hidden} tabIndex={0} onKeyDown={onKey(f)}>
            <span className="field-row-label">{f.label}{f.isBuiltin && <span className="hint"> · built-in</span>}</span>
            <span className="hint">{kindSummary(f, listName, typeName)}</span>
            <span className="row-actions">
              <button type="button" className="btn btn-quiet btn-icon" data-testid={`field-up-${f.key}`} aria-label={`Move ${f.label} up`}
                disabled={i === 0} onClick={() => move(f, -1)}>↑</button>
              <button type="button" className="btn btn-quiet btn-icon" data-testid={`field-down-${f.key}`} aria-label={`Move ${f.label} down`}
                disabled={i === group.fields.length - 1} onClick={() => move(f, 1)}>↓</button>
              {props.onEdit && (
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`edit-field-${f.key}`} aria-label={`Edit ${f.label}`}
                  onClick={() => props.onEdit!(f)}>✎</button>
              )}
              <button type="button" className="btn btn-quiet btn-icon" data-testid={`toggle-field-hidden-${f.key}`}
                aria-label={f.hidden ? `Show ${f.label}` : `Hide ${f.label}`} aria-pressed={f.hidden} title={f.hidden ? 'Hidden on cards — click to show' : 'Hide on cards'}
                onClick={() => void run(() => repos.typeEdit.updateField(f.id, { hidden: !f.hidden }))}>{f.hidden ? '◌' : '👁'}</button>
              {!f.isBuiltin && (
                <button type="button" className="btn btn-quiet btn-icon btn-danger" data-testid={`delete-field-${f.key}`} aria-label={`Delete ${f.label}`}
                  onClick={() => void askDelete(f)}>🗑</button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {group.fields.length === 0 && <p className="hint">No fields yet.</p>}
      {props.onEdit && <button type="button" className="btn btn-quiet" data-testid="add-field" onClick={() => props.onEdit!(null)}>+ Add field</button>}
      {(deleted.data ?? []).length > 0 && (
        <details className="deleted-list" data-testid="deleted-fields">
          <summary>Deleted fields ({deleted.data!.length})</summary>
          <ul>
            {deleted.data!.map((f) => (
              <li key={f.id}>
                <span>{f.label}</span>
                <button type="button" className="btn btn-quiet" data-testid={`restore-field-${f.key}`}
                  onClick={() => void run(() => repos.typeEdit.restoreField(f.id))}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      {deleting && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label="Delete field">
            <h2 className="dialog-title">Delete “{deleting.field.label}”?</h2>
            <p data-testid="delete-field-impact">
              {deleting.cards === 0
                ? `No card has a ${deleting.field.label} yet.`
                : `${deleting.cards === 1 ? '1 card has' : `${deleting.cards.toLocaleString('en-US')} cards have`} a ${deleting.field.label}. The values are kept and come back if you restore the field.`}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setDeleting(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-field"
                onClick={() => {
                  const f = deleting.field;
                  setDeleting(null);
                  void run(() => repos.typeEdit.deleteField(f.id));
                }}>
                Delete field
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
