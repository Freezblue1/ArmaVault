import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { TypeIcon } from '../icons';
import { importableKeys } from '../../core/wiki/candidates';
import { invalidateCards, useCardType, useCardTypes } from '../queries';
import { useRepos } from '../repo-context';

export function NewCardDialog(props: { onClose: () => void }) {
  const types = useCardTypes().data ?? [];
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [typeKey, setTypeKey] = useState('tank');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const picked = useCardType(typeKey).data;
  const keys = importableKeys();
  const canImport = !!picked && picked.groups.some((g) => g.fields.some((f) => !f.hidden && keys.has(f.key)));
  const fromWiki = () => {
    props.onClose();
    void navigate(`/import/wiki?type=${encodeURIComponent(typeKey)}&q=${encodeURIComponent(name.trim())}`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const card = await repos.cards.create({ typeKey, name });
      await invalidateCards(client);
      props.onClose();
      void navigate(`/card/${card.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="new-card-title" onSubmit={(e) => void submit(e)}>
        <h2 id="new-card-title" className="dialog-title">New card</h2>
        <fieldset className="type-picker">
          <legend>Type</legend>
          {types.map((t) => (
            <label key={t.key} className="type-option" data-selected={t.key === typeKey}>
              <input
                type="radio"
                name="type"
                value={t.key}
                checked={t.key === typeKey}
                data-testid={`new-card-type-${t.key}`}
                onChange={() => {
                  setTypeKey(t.key);
                  nameRef.current?.focus();
                }}
              />
              <TypeIcon icon={t.icon} />
              {t.name}
            </label>
          ))}
        </fieldset>
        <label className="field-label" htmlFor="new-card-name">Name</label>
        <input
          id="new-card-name"
          ref={nameRef}
          className="input"
          autoFocus
          placeholder="e.g. Tiger I"
          data-testid="new-card-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
          <button type="button" className="btn" data-testid="new-card-wiki" disabled={!canImport} onClick={fromWiki}>From Wikipedia…</button>
          <button type="submit" className="btn btn-primary" data-testid="new-card-submit">Create card</button>
        </div>
      </form>
    </div>
  );
}
