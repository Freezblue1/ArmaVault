import { useEffect, useRef, useState } from 'react';
import { pendingSaves } from '../pending-saves';
import { errorMessage, type FieldEditorProps } from './types';
import { useOptimisticValue } from './useOptimisticValue';

const listOf = (v: FieldEditorProps['value']): string[] => (Array.isArray(v?.v) ? (v.v as string[]) : []);

/** A list of short strings (alternate names, strengths…): chips plus an input that adds on Enter. */
export function MultiTextField(p: FieldEditorProps) {
  const opt = useOptimisticValue(p.value, p.onChange);
  const items = listOf(opt.current);
  const [editing, setEditing] = useState(false);
  const [text, setTextState] = useState('');
  const textRef = useRef('');
  const [error, setError] = useState<string | null>(null);

  const setText = (t: string) => {
    textRef.current = t;
    setTextState(t);
  };

  const change = async (fn: (current: string[]) => string[]) => {
    try {
      setError(null);
      await opt.update((cur) => {
        const next = fn(listOf(cur));
        return next.length ? { ...cur, v: next } : undefined;
      });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  /** Adds whatever is typed (if anything) as a new entry. */
  const add = async () => {
    const t = textRef.current.trim();
    setText('');
    if (t) await change((current) => (current.includes(t) ? current : [...current, t]));
  };

  useEffect(() => {
    if (!editing) return;
    return pendingSaves.onFlush(() => {
      void add();
    });
    // add only reads refs and stable setters
  }, [editing]);

  if (!editing) {
    return (
      <button type="button" className={`field-display${items.length ? '' : ' empty'}`} aria-label={`Edit ${p.def.label}`}
        onClick={() => setEditing(true)}>
        {items.length === 0 ? 'Empty' : <span className="chips">{items.map((s) => <span className="chip" key={s}>{s}</span>)}</span>}
      </button>
    );
  }
  return (
    <div>
      {items.length > 0 && (
        <div className="chips rows-actions">
          {items.map((s) => (
            <span className="chip" key={s}>
              {s}
              <button type="button" aria-label={`Remove ${s}`} onMouseDown={(e) => e.preventDefault()}
                onClick={() => void change((current) => current.filter((x) => x !== s))}>×</button>
            </span>
          ))}
        </div>
      )}
      <input
        className="input"
        autoFocus
        aria-label={p.def.label}
        placeholder="Type and press Enter to add"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void add().then(() => setEditing(false))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void add();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setText('');
            setEditing(false);
          }
        }}
      />
      {error && <p className="field-error" role="alert" data-testid={`field-error-${p.idBase}`}>{error}</p>}
    </div>
  );
}
