import { useState } from 'react';
import { errorMessage, type FieldEditorProps } from './types';

/** A list of short strings (alternate names, strengths…): chips plus an input that adds on Enter. */
export function MultiTextField(p: FieldEditorProps) {
  const items = (p.value?.v as string[] | undefined) ?? [];
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async (next: string[]) => {
    try {
      setError(null);
      await p.onChange(next.length ? { ...p.value, v: next } : undefined);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const add = async () => {
    const t = text.trim();
    setText('');
    if (t && !items.includes(t)) await save([...items, t]);
  };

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
                onClick={() => void save(items.filter((x) => x !== s))}>×</button>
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
