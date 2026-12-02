import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ChoiceConfig } from '../../core/domain/types';
import { foldText } from '../../core/text';
import { qk, useAllowsQuickAdd, useChoices } from '../queries';
import { useRepos } from '../repo-context';
import { Combo, type ComboOption } from './Combo';
import { errorMessage, type FieldEditorProps } from './types';

export function ChoiceField(p: FieldEditorProps) {
  const repos = useRepos();
  const client = useQueryClient();
  const listKey = repos.choices.listKeyFor(p.def, p.typeKey);
  const items = useChoices(listKey).data ?? [];
  const canAdd = useAllowsQuickAdd(listKey).data ?? false;
  const multi = Boolean((p.def.config as ChoiceConfig).multi);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const selected: string[] = multi
    ? ((p.value?.v as string[] | undefined) ?? [])
    : typeof p.value?.v === 'string' ? [p.value.v] : [];
  const labelOf = (key: string) => items.find((i) => i.key === key)?.label ?? key;

  const save = async (keys: string[]) => {
    try {
      setError(null);
      await p.onChange(keys.length === 0 ? undefined : { v: multi ? keys : keys[0] });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const q = foldText(query);
  const options: ComboOption[] = items
    .filter((i) => !selected.includes(i.key) && (!q || foldText(i.label).includes(q)))
    .slice(0, 50)
    .map((i) => ({ value: i.key, label: i.label }));
  if (canAdd && q && !items.some((i) => foldText(i.label) === q)) {
    options.push({ value: query.trim(), label: `Add “${query.trim()}”`, create: true });
  }

  const pick = async (o: ComboOption) => {
    let key = o.value;
    if (o.create) {
      try {
        key = (await repos.choices.quickAdd(listKey, o.value)).key;
        await client.invalidateQueries({ queryKey: qk.choices(listKey) });
      } catch (err) {
        setError(errorMessage(err));
        return;
      }
    }
    setQuery('');
    if (multi) {
      await save([...selected, key]);
    } else {
      await save([key]);
      setEditing(false);
    }
  };

  const chips = (removable: boolean) => (
    <span className="chips">
      {selected.map((k) => (
        <span className="chip" key={k}>
          {labelOf(k)}
          {removable && (
            <button type="button" aria-label={`Remove ${labelOf(k)}`} onMouseDown={(e) => e.preventDefault()}
              onClick={() => void save(selected.filter((x) => x !== k))}>×</button>
          )}
        </span>
      ))}
    </span>
  );

  if (!editing) {
    return (
      <button type="button" className={`field-display${selected.length ? '' : ' empty'}`} aria-label={`Edit ${p.def.label}`}
        onClick={() => setEditing(true)}>
        {selected.length === 0 ? 'Empty' : multi ? chips(false) : labelOf(selected[0]!)}
      </button>
    );
  }
  return (
    <div>
      {multi && selected.length > 0 && <div className="rows-actions">{chips(true)}</div>}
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
        placeholder={canAdd ? 'Type to search or add' : 'Type to search'}
      />
      {!multi && selected.length > 0 && (
        <button type="button" className="btn btn-quiet" onMouseDown={(e) => e.preventDefault()}
          onClick={() => void save([]).then(() => setEditing(false))}>Clear</button>
      )}
      {error && <p className="field-error" role="alert" data-testid={`field-error-${p.idBase}`}>{error}</p>}
    </div>
  );
}
