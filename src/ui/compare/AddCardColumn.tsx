import { useEffect, useRef, useState } from 'react';
import { Combo, type ComboOption } from '../fields/Combo';
import { useCards } from '../queries';

/** Type-ahead to add a card as a new column. */
export function AddCardColumn(props: { exclude: string[]; onAdd: (id: string) => void; autoFocus?: boolean }) {
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const q = query.trim();
  const found = useCards({ nameQuery: q, limit: 8 }).data ?? [];
  const options: ComboOption[] = q ? found.filter((c) => !props.exclude.includes(c.id)).map((c) => ({ value: c.id, label: c.name })) : [];

  useEffect(() => {
    if (props.autoFocus) box.current?.querySelector('input')?.focus();
  }, [props.autoFocus]);

  return (
    <div className="compare-add" data-testid="compare-add" ref={box}>
      <Combo label="Add card" placeholder="Add card…" query={query} onQuery={setQuery} options={options}
        onPick={(o) => {
          setQuery('');
          props.onAdd(o.value);
        }}
        onClose={() => setQuery('')} />
    </div>
  );
}
