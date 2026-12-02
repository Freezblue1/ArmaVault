import { useId, useState } from 'react';

export type ComboOption = { value: string; label: string; create?: boolean };

/** Type-ahead input with a listbox of options. Clicking or Enter picks; Escape or blur closes. */
export function Combo(props: {
  label: string;
  query: string;
  onQuery: (q: string) => void;
  options: ComboOption[];
  onPick: (option: ComboOption) => void;
  onClose: () => void;
  /** Called when Enter is pressed while there is no option yet (e.g. results still loading). */
  onEnterWithoutOption?: () => void;
  placeholder?: string;
}) {
  const listId = useId();
  const [active, setActive] = useState(0);
  const options = props.options;
  const current = options[Math.min(active, options.length - 1)];

  return (
    <div className="combo">
      <input
        className="input"
        role="combobox"
        aria-label={props.label}
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={current ? `${listId}-${options.indexOf(current)}` : undefined}
        autoFocus
        placeholder={props.placeholder ?? 'Type to search'}
        value={props.query}
        onChange={(e) => {
          setActive(0);
          props.onQuery(e.target.value);
        }}
        onBlur={props.onClose}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (current) props.onPick(current);
            else props.onEnterWithoutOption?.();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            props.onClose();
          }
        }}
      />
      {options.length > 0 && (
        <ul className="combo-list" role="listbox" id={listId} aria-label={props.label}>
          {options.map((o, i) => (
            <li
              key={`${o.create ? '+' : ''}${o.value}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o === current}
              className={`combo-option${o.create ? ' create' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => props.onPick(o)}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
