import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { CardCategory } from '../../../core/domain/types';
import { useRepos } from '../../repo-context';
import { invalidateTypes, useCardTypes } from '../../queries';
import { TYPE_ICONS, TYPE_ICON_NAMES, TypeIcon } from '../../icons';

/** "New type": name, plural, icon, kind and what to start from (spec §6.2). */
export function NewTypeDialog(props: { onClose: () => void }) {
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const types = useCardTypes().data ?? [];
  const [name, setName] = useState('');
  const [plural, setPlural] = useState('');
  const [pluralEdited, setPluralEdited] = useState(false);
  const [icon, setIcon] = useState('box');
  const [category, setCategory] = useState<CardCategory>('vehicle');
  const [startFrom, setStartFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const t = await repos.typeEdit.createType({
        name, namePlural: plural, icon, category, ...(startFrom ? { startFrom } : {}),
      });
      await invalidateTypes(client);
      props.onClose();
      void navigate(`/settings/types/${t.key}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <form className="dialog new-type-dialog" role="dialog" aria-label="New card type" onSubmit={(e) => void submit(e)}>
        <h2 className="dialog-title">New card type</h2>
        <div className="form-grid">
          <label className="form-field">
            <span>Name</span>
            <input className="input" data-testid="new-type-name" autoFocus value={name} placeholder="e.g. Helicopter"
              onChange={(e) => {
                setName(e.target.value);
                if (!pluralEdited) setPlural(e.target.value.trim() ? `${e.target.value.trim()}s` : '');
              }} />
          </label>
          <label className="form-field">
            <span>Plural</span>
            <input className="input" data-testid="new-type-plural" value={plural}
              onChange={(e) => { setPlural(e.target.value); setPluralEdited(true); }} />
          </label>
        </div>
        <fieldset className="form-field">
          <legend>Icon</legend>
          <div className="icon-picker">
            {TYPE_ICONS.map((i) => (
              <button key={i} type="button" className="icon-choice" data-testid={`new-type-icon-${i}`} aria-pressed={icon === i}
                aria-label={TYPE_ICON_NAMES[i]} title={TYPE_ICON_NAMES[i]} onClick={() => setIcon(i)}>
                <TypeIcon icon={i} />
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="form-field">
          <legend>Kind</legend>
          <label className="check-row">
            <input type="radio" name="new-type-category" data-testid="new-type-category-vehicle" checked={category === 'vehicle'} onChange={() => setCategory('vehicle')} />
            Vehicle — listed in the library, with lineage, timeline and comparison
          </label>
          <label className="check-row">
            <input type="radio" name="new-type-category" data-testid="new-type-category-reference" checked={category === 'reference'} onChange={() => setCategory('reference')} />
            Reference — like Gun or Engine, found through links and search
          </label>
        </fieldset>
        <label className="form-field">
          <span>Start from</span>
          <select className="input" data-testid="new-type-start" value={startFrom} onChange={(e) => setStartFrom(e.target.value)}>
            <option value="">Blank (the shared sections only)</option>
            {types.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
          </select>
        </label>
        {startFrom && <p className="hint">Sections shared by every type stay shared; the others are copied for the new type, which can then change them freely.</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" data-testid="new-type-submit" disabled={busy || !name.trim()}>Create type</button>
        </div>
      </form>
    </div>
  );
}
