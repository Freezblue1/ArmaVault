import { useState } from 'react';

/** Rename and delete for a collection, tag or smart collection page. */
export function ViewActions(props: { name: string; what: string; onRename: (name: string) => Promise<void>; onDelete: () => Promise<void> }) {
  const [renaming, setRenaming] = useState(false);
  const [text, setText] = useState(props.name);
  const [confirming, setConfirming] = useState(false);

  const commit = async () => {
    setRenaming(false);
    if (text.trim() && text.trim() !== props.name) await props.onRename(text.trim());
  };

  return (
    <span className="view-actions">
      {renaming ? (
        <input className="input" autoFocus data-testid="rename-view-input" aria-label={`Rename ${props.what}`} value={text}
          onChange={(e) => setText(e.target.value)} onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commit();
            if (e.key === 'Escape') setRenaming(false);
          }} />
      ) : (
        <button type="button" className="btn btn-quiet" data-testid="rename-view" onClick={() => { setText(props.name); setRenaming(true); }}>Rename</button>
      )}
      <button type="button" className="btn btn-quiet btn-danger" data-testid="delete-view" onClick={() => setConfirming(true)}>Delete</button>
      {confirming && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label={`Delete ${props.what}`}>
            <h2 className="dialog-title">Delete “{props.name}”?</h2>
            <p>The {props.what} is removed. The cards in it are not deleted.</p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-view"
                onClick={() => void props.onDelete().then(() => setConfirming(false))}>Delete {props.what}</button>
            </div>
          </div>
        </div>
      )}
    </span>
  );
}

/** "Save as smart collection": asks for a name inline. */
export function SaveSmart(props: { onSave: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const save = async () => {
    const clean = name.trim();
    setOpen(false);
    setName('');
    if (clean) await props.onSave(clean);
  };
  return open ? (
    <input className="input smart-input" autoFocus data-testid="smart-name" aria-label="Smart collection name" placeholder="Name this view"
      value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void save();
        if (e.key === 'Escape') setOpen(false);
      }} />
  ) : (
    <button type="button" className="btn btn-quiet" data-testid="save-smart" onClick={() => setOpen(true)}>Save as smart collection</button>
  );
}
