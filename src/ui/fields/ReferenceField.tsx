import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReferenceConfig } from '../../core/domain/types';
import { foldText } from '../../core/text';
import { TypeIcon } from '../icons';
import { invalidateCards, useCardLabel, useCardTypes } from '../queries';
import { useRepos } from '../repo-context';
import { Combo, type ComboOption } from './Combo';
import { errorMessage, type FieldEditorProps } from './types';

export function CardRefLink(props: { id: string }) {
  const label = useCardLabel(props.id).data;
  const types = useCardTypes().data ?? [];
  if (label === undefined) return <span className="ref-link">…</span>;
  if (label === null) return <span className="ref-link deleted">Missing card</span>;
  const icon = types.find((t) => t.key === label.typeKey)?.icon ?? '';
  return (
    <Link to={`/card/${props.id}`} className={`ref-link${label.deleted ? ' deleted' : ''}`}>
      <TypeIcon icon={icon} />
      {label.deleted ? `${label.name} (deleted)` : label.name}
    </Link>
  );
}

export function ReferenceField(p: FieldEditorProps) {
  const repos = useRepos();
  const client = useQueryClient();
  const cfg = p.def.config as ReferenceConfig;
  const multi = Boolean(cfg.multi);
  const types = useCardTypes().data ?? [];
  const targetType = types.find((t) => t.key === cfg.targetTypes[0]);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const selected: string[] = multi
    ? ((p.value?.v as string[] | undefined) ?? [])
    : typeof p.value?.v === 'string' ? [p.value.v] : [];

  // Keep showing the previous results while the next search loads, and offer "Create" only once
  // the current search has answered, so a fast Enter never creates a duplicate of an existing card.
  const search = useQuery({
    queryKey: ['cards', 'list', { typeKeys: cfg.targetTypes, nameQuery: query, limit: 20 }],
    queryFn: () => repos.cards.list({ typeKeys: cfg.targetTypes, nameQuery: query, limit: 20 }),
    enabled: editing,
    placeholderData: keepPreviousData,
  });
  const candidates = (search.data ?? []).filter((c) => !foldText(query) || foldText(c.name).includes(foldText(query)));
  const searching = search.isFetching || search.isPlaceholderData;

  const save = async (ids: string[]) => {
    try {
      setError(null);
      await p.onChange(ids.length === 0 ? undefined : { v: multi ? ids : ids[0] });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const q = foldText(query);
  const options: ComboOption[] = candidates
    .filter((c) => c.id !== p.card.id && !selected.includes(c.id))
    .map((c) => ({ value: c.id, label: c.name }));
  if (cfg.quickCreate && q && targetType && !searching && !candidates.some((c) => foldText(c.name) === q)) {
    options.push({ value: query.trim(), label: `Create ${targetType.name} card “${query.trim()}”`, create: true });
  }

  const pick = async (o: ComboOption) => {
    let id = o.value;
    if (o.create && targetType) {
      try {
        id = (await repos.cards.create({ typeKey: targetType.key, name: o.value })).id;
        await invalidateCards(client);
      } catch (err) {
        setError(errorMessage(err));
        return;
      }
    }
    setQuery('');
    if (multi) {
      await save([...selected, id]);
    } else {
      await save([id]);
      setEditing(false);
    }
  };

  // Enter pressed while the search was still loading: pick the first result once it arrives.
  const [enterPending, setEnterPending] = useState(false);
  const first = options[0];
  useEffect(() => {
    if (!enterPending || searching) return;
    setEnterPending(false);
    if (first) void pick(first);
    // pick is recreated each render; the effect only needs to react to the search finishing
  }, [enterPending, searching, first?.value, first?.create]);

  if (!editing) {
    return (
      <div className="number-edit">
        {selected.length === 0 ? (
          <button type="button" className="field-display empty" aria-label={`Edit ${p.def.label}`} onClick={() => setEditing(true)}>
            Empty
          </button>
        ) : (
          <>
            <span className="chips">{selected.map((id) => <CardRefLink key={id} id={id} />)}</span>
            <button type="button" className="btn btn-quiet" aria-label={`Change ${p.def.label}`} onClick={() => setEditing(true)}>
              Change
            </button>
          </>
        )}
      </div>
    );
  }
  return (
    <div>
      {selected.length > 0 && (
        <div className="chips rows-actions">
          {selected.map((id) => (
            <span className="chip" key={id}>
              <CardRefLink id={id} />
              <button type="button" aria-label="Remove link" onMouseDown={(e) => e.preventDefault()}
                onClick={() => void save(selected.filter((x) => x !== id))}>×</button>
            </span>
          ))}
        </div>
      )}
      <Combo
        label={p.def.label}
        query={query}
        onQuery={setQuery}
        options={options}
        onPick={(o) => void pick(o)}
        onClose={() => {
          setQuery('');
          setEditing(false);
        }}
        onEnterWithoutOption={() => setEnterPending(true)}
        placeholder={targetType ? `Find or create a ${targetType.name.toLowerCase()}` : 'Type to search'}
      />
      {error && <p className="field-error" role="alert" data-testid={`field-error-${p.idBase}`}>{error}</p>}
    </div>
  );
}
