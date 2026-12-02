import type { ReactNode } from 'react';
import type { useInlineEdit } from './useInlineEdit';

/** Shared display/edit chrome for single-line editors. */
export function InlineInput(props: {
  edit: ReturnType<typeof useInlineEdit>;
  idBase: string;
  label: string;
  display: ReactNode;
  isEmpty: boolean;
  placeholder?: string;
  suffix?: ReactNode;
  hint?: string;
}) {
  const { edit, idBase, label } = props;
  if (!edit.editing) {
    return (
      <button type="button" className={`field-display${props.isEmpty ? ' empty' : ''}`} aria-label={`Edit ${label}`} onClick={edit.start}>
        {props.isEmpty ? 'Empty' : props.display}
      </button>
    );
  }
  const errorId = `field-error-${idBase}`;
  return (
    <div>
      <div className="number-edit">
        <input
          className="input"
          autoFocus
          aria-label={label}
          aria-invalid={edit.error ? true : undefined}
          aria-describedby={edit.error ? errorId : undefined}
          placeholder={props.placeholder ?? props.hint}
          title={props.hint}
          value={edit.text}
          onChange={(e) => edit.setText(e.target.value)}
          onBlur={() => void edit.commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void edit.commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              edit.cancel();
            }
          }}
        />
        {props.suffix}
      </div>
      {edit.error && (
        <p className="field-error" id={errorId} data-testid={errorId} role="alert">
          {edit.error}
        </p>
      )}
    </div>
  );
}
