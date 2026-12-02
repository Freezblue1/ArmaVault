import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { foldText } from '../../../core/text';
import { toSI, fromSI, unitLabel } from '../../../core/units/units';
import { parseNumberInput } from '../../../core/units/format';
import { useCardLabel } from '../../queries';
import { useRepos } from '../../repo-context';

/** Checkbox list with a quick filter box when it is long. */
export function CheckList(props: {
  options: { value: string; label: string; group?: string }[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const [q, setQ] = useState('');
  const fold = foldText(q);
  const shown = props.options.filter((o) => !fold || foldText(o.label).includes(fold));
  let lastGroup: string | undefined;
  return (
    <div className="check-list">
      {props.options.length > 12 && (
        <input className="input" placeholder="Filter the list" aria-label="Filter the list" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <div className="check-scroll">
        {shown.map((o) => {
          const heading = o.group && o.group !== lastGroup ? <div className="check-group">{o.group}</div> : null;
          lastGroup = o.group;
          return (
            <div key={`${o.group ?? ''}:${o.value}`}>
              {heading}
              <label className="check-row">
                <input
                  type="checkbox"
                  aria-label={o.label}
                  checked={props.selected.includes(o.value)}
                  onChange={(e) => props.onChange(e.target.checked ? [...props.selected, o.value] : props.selected.filter((v) => v !== o.value))}
                />
                {o.label}
              </label>
            </div>
          );
        })}
        {shown.length === 0 && <p className="sidebar-empty">Nothing matches.</p>}
      </div>
    </div>
  );
}

function SelectedCard(props: { id: string; onRemove: () => void }) {
  const label = useCardLabel(props.id).data;
  return (
    <span className="chip">
      {label?.name ?? '…'}
      <button type="button" aria-label={`Remove ${label?.name ?? 'card'}`} onClick={props.onRemove}>×</button>
    </span>
  );
}

/** Search cards of the given types and tick the ones to match. */
export function CardPicker(props: { typeKeys: string[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const repos = useRepos();
  const [q, setQ] = useState('');
  const results = useQuery({
    queryKey: ['cards', 'list', { typeKeys: props.typeKeys, nameQuery: q, limit: 20 }],
    queryFn: () => repos.cards.list({ typeKeys: props.typeKeys, nameQuery: q, limit: 20 }),
  }).data ?? [];
  return (
    <div className="check-list">
      {props.selected.length > 0 && (
        <div className="chips">
          {props.selected.map((id) => <SelectedCard key={id} id={id} onRemove={() => props.onChange(props.selected.filter((x) => x !== id))} />)}
        </div>
      )}
      <input className="input" data-testid="card-search" placeholder="Type a name" aria-label="Find a card" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="check-scroll">
        {results.map((c) => (
          <label key={c.id} className="check-row">
            <input
              type="checkbox"
              aria-label={c.name}
              checked={props.selected.includes(c.id)}
              onChange={(e) => props.onChange(e.target.checked ? [...props.selected, c.id] : props.selected.filter((x) => x !== c.id))}
            />
            {c.name}
          </label>
        ))}
      </div>
    </div>
  );
}

const toText = (si: number | undefined, unit: string) => (si === undefined ? '' : String(Number(fromSI(si, unit).toPrecision(10))));

/** From / to inputs in a display unit; values are kept in SI. Empty means unbounded. */
export function RangeInputs(props: {
  unit: string;
  min?: number;
  max?: number;
  onChange: (r: { min?: number; max?: number }) => void;
}) {
  const [a, setA] = useState(toText(props.min, props.unit));
  const [b, setB] = useState(toText(props.max, props.unit));
  const [error, setError] = useState<string | null>(null);
  const read = (s: string) => {
    if (!s.trim()) return undefined;
    const r = parseNumberInput(s);
    return 'error' in r ? null : toSI(r.value, props.unit);
  };
  const update = (na: string, nb: string) => {
    const min = read(na);
    const max = read(nb);
    if (min === null || max === null) {
      setError('Enter numbers, e.g. 75 or 1,000');
      return;
    }
    setError(null);
    props.onChange({ ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) });
  };
  const unit = unitLabel(props.unit);
  return (
    <div>
      <div className="range-inputs">
        <label>From <input className="input" data-testid="range-min" inputMode="decimal" value={a}
          onChange={(e) => { setA(e.target.value); update(e.target.value, b); }} /></label>
        <label>to <input className="input" data-testid="range-max" inputMode="decimal" value={b}
          onChange={(e) => { setB(e.target.value); update(a, e.target.value); }} /></label>
        {unit && <span className="unit">{unit}</span>}
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
