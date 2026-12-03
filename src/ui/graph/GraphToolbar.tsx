import { useState } from 'react';
import type { RelationCategory } from '../../core/builtin/relation-types';
import type { GraphShow } from '../../core/repo';
import { CardPicker } from '../library/filters/pickers';
import { useCardTypes, useCollections, useSmartCollections } from '../queries';
import { LINE_KINDS } from './GraphCanvas';

const CATEGORIES: RelationCategory[] = ['lineage', 'rival', 'shared', 'together', 'custom'];

/** Layout select, Save as, Rename and Delete. */
export function LayoutBar(props: {
  layoutId: string | null;
  layouts: { id: string; name: string; nodeCount: number }[];
  onOpen: (id: string | null) => void;
  onSaveAs: (name: string) => Promise<void>;
  onRename: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [naming, setNaming] = useState<null | 'save-as' | 'rename'>(null);
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = props.layouts.find((l) => l.id === props.layoutId);

  const submit = async () => {
    try {
      setError(null);
      if (naming === 'save-as') await props.onSaveAs(name);
      else await props.onRename(name);
      setNaming(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="graph-bar" role="group" aria-label="Layouts">
      <label className="toolbar-field">
        Layout
        <select className="input" data-testid="graph-layout" value={props.layoutId ?? ''} onChange={(e) => props.onOpen(e.target.value || null)}>
          <option value="">Scratch canvas</option>
          {props.layouts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      {naming ? (
        <span className="graph-naming">
          <input className="input" autoFocus data-testid="graph-layout-name" aria-label="Layout name" placeholder="Layout name" value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
              if (e.key === 'Escape') setNaming(null);
            }} />
          <button type="button" className="btn btn-primary" onClick={() => void submit()}>{naming === 'save-as' ? 'Save' : 'Rename'}</button>
          <button type="button" className="btn" onClick={() => setNaming(null)}>Cancel</button>
          {error && <span className="field-error" role="alert">{error}</span>}
        </span>
      ) : (
        <>
          <button type="button" className="btn" data-testid="graph-save-as" onClick={() => { setName(''); setError(null); setNaming('save-as'); }}>Save as layout…</button>
          {current && (
            <>
              <button type="button" className="btn btn-quiet" data-testid="graph-rename" onClick={() => { setName(current.name); setError(null); setNaming('rename'); }}>Rename</button>
              <button type="button" className="btn btn-quiet" data-testid="graph-delete" onClick={() => setConfirming(true)}>Delete</button>
            </>
          )}
        </>
      )}
      {confirming && current && (
        <div role="alertdialog" aria-label="Delete layout" className="graph-confirm">
          <p>Delete the layout “{current.name}”? The cards on it stay in your library.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" data-testid="graph-delete-confirm"
              onClick={() => { setConfirming(false); void props.onDelete(); }}>Delete layout</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Add cards, Add from, Focus, Arrange, Unpin all and the visibility toggles. */
export function GraphToolbar(props: {
  show: GraphShow;
  onShow: (s: GraphShow) => void;
  onAdd: (ids: string[]) => void;
  onAddFrom: (source: string) => void;
  onFocus: (cardId: string, levels: 1 | 2 | 3) => void;
  onArrange: () => void;
  onUnpin: () => void;
  busy: boolean;
}) {
  const cardTypes = useCardTypes().data ?? [];
  const collections = useCollections().data ?? [];
  const smart = useSmartCollections().data ?? [];
  const [panel, setPanel] = useState<null | 'add' | 'focus'>(null);
  const [levels, setLevels] = useState<1 | 2 | 3>(1);
  const typeKeys = cardTypes.map((t) => t.key);
  const toggle = (c: RelationCategory) => props.onShow({
    ...props.show,
    categories: props.show.categories.includes(c) ? props.show.categories.filter((x) => x !== c) : CATEGORIES.filter((x) => x === c || props.show.categories.includes(x)),
  });

  return (
    <div className="graph-tools">
      <div className="graph-bar" role="group" aria-label="Add cards">
        <button type="button" className={`btn${panel === 'add' ? ' active' : ''}`} data-testid="graph-add-search" aria-expanded={panel === 'add'}
          onClick={() => setPanel(panel === 'add' ? null : 'add')}>Add cards</button>
        <select className="input" data-testid="graph-add-from" aria-label="Add from" value="" disabled={props.busy}
          onChange={(e) => { if (e.target.value) props.onAddFrom(e.target.value); }}>
          <option value="">Add from…</option>
          <option value="library">Current library filter</option>
          {collections.length > 0 && (
            <optgroup label="Collections">
              {collections.map((c) => <option key={c.id} value={`collection:${c.id}`}>{c.name}</option>)}
            </optgroup>
          )}
          {smart.length > 0 && (
            <optgroup label="Smart collections">
              {smart.map((s) => <option key={s.id} value={`smart:${s.id}`}>{s.name}</option>)}
            </optgroup>
          )}
        </select>
        <button type="button" className={`btn${panel === 'focus' ? ' active' : ''}`} data-testid="graph-focus" aria-expanded={panel === 'focus'}
          onClick={() => setPanel(panel === 'focus' ? null : 'focus')}>Focus…</button>
        <button type="button" className="btn" data-testid="graph-arrange" onClick={props.onArrange} disabled={props.busy}>Arrange</button>
        <button type="button" className="btn btn-quiet" data-testid="graph-unpin" onClick={props.onUnpin}>Unpin all</button>
      </div>
      {panel === 'add' && (
        <div className="graph-panel" data-testid="graph-add-panel">
          <p className="hint">Tick cards to put them on the canvas.</p>
          <CardPicker typeKeys={typeKeys} selected={[]} onChange={(ids) => props.onAdd(ids)} />
        </div>
      )}
      {panel === 'focus' && (
        <div className="graph-panel" data-testid="graph-focus-panel">
          <label className="toolbar-field">
            Levels
            <select className="input" data-testid="graph-focus-levels" value={levels} onChange={(e) => setLevels(Number(e.target.value) as 1 | 2 | 3)}>
              <option value={1}>1 (directly related)</option>
              <option value={2}>2</option>
              <option value={3}>3</option>
            </select>
          </label>
          <p className="hint">Pick a card: it comes onto the canvas with the cards related to it.</p>
          <CardPicker typeKeys={typeKeys} selected={[]} onChange={(ids) => { if (ids[0]) props.onFocus(ids[0], levels); }} />
        </div>
      )}
      <div className="graph-bar graph-toggles" role="group" aria-label="Lines to show">
        {CATEGORIES.map((c) => (
          <label key={c} className="check-row">
            <input type="checkbox" data-testid={`graph-show-${c}`} checked={props.show.categories.includes(c)} onChange={() => toggle(c)} />
            {LINE_KINDS[c]!.label}
          </label>
        ))}
        <label className="check-row">
          <input type="checkbox" data-testid="graph-show-shared" checked={props.show.sharedParts} onChange={() => props.onShow({ ...props.show, sharedParts: !props.show.sharedParts })} />
          Shared guns and engines
        </label>
        <label className="check-row">
          <input type="checkbox" data-testid="graph-show-links" checked={props.show.links} onChange={() => props.onShow({ ...props.show, links: !props.show.links })} />
          Links between cards
        </label>
      </div>
    </div>
  );
}
