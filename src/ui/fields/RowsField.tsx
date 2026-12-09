import { Fragment, useRef, useState } from 'react';
import type { FieldValue, Row, RowsConfig } from '../../core/domain/types';
import { defaultIdGen } from '../../core/ids';
import { mergeKeepingCites } from '../../core/citations/cites';
import { FieldCites } from '../citations/citations';
import { FieldEditor } from './FieldEditor';
import { errorMessage, type FieldEditorProps } from './types';
import { useOptimisticValue } from './useOptimisticValue';

const hasCells = (r: Row) => Object.keys(r).some((k) => k !== '_id');

/**
 * A table of structured rows (armament, armor zones, engagements…). Rows added with "Add row" stay
 * local until a cell is filled, since empty rows are not stored. Columns of kind "rows" open an
 * indented sub-table under their row.
 */
const rowsOf = (v: FieldValue | undefined): Row[] => (Array.isArray(v?.v) ? (v.v as Row[]) : []);

export function RowsField(p: FieldEditorProps) {
  const cfg = p.def.config as RowsConfig;
  const opt = useOptimisticValue(p.value, p.onChange);
  const saved = rowsOf(opt.current);
  const [drafts, setDraftsState] = useState<Row[]>([]);
  const draftsRef = useRef<Row[]>(drafts);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const rows = [...saved, ...drafts.filter((d) => !saved.some((s) => s._id === d._id))];
  const nestedCols = cfg.columns.filter((c) => c.kind === 'rows');
  const citeField = p.citeBase?.field ?? p.def.key;
  const rowPrefix = p.citeBase?.rowPrefix ?? '';

  const setDrafts = (next: Row[]) => {
    draftsRef.current = next;
    setDraftsState(next);
  };

  /** Applies `fn` to the latest stored rows (including saves still in flight) and saves the result. */
  const change = async (fn: (current: Row[]) => Row[]) => {
    try {
      setError(null);
      await opt.update((cur) => {
        const next = fn(rowsOf(cur));
        return next.length ? { ...cur, v: next } : undefined;
      });
    } catch (err) {
      setError(errorMessage(err));
      throw err;
    }
  };

  const updateCell = (rowId: string, colKey: string, v: FieldValue | undefined) =>
    change((current) => {
      const all = [...current, ...draftsRef.current.filter((d) => !current.some((s) => s._id === d._id))];
      const next = all.map((r) => {
        if (r._id !== rowId) return r;
        const copy: Row = { ...r };
        // Shown at once as it will be stored: the cell keeps its citations (Phase 5 design §8).
        const merged = mergeKeepingCites(r[colKey] as FieldValue | undefined, v);
        if (merged === undefined) delete copy[colKey];
        else copy[colKey] = merged;
        return copy;
      });
      // Keep unsaved rows locally until the stored value includes them, so they never blink out.
      setDrafts(next.filter((r) => !current.some((s) => s._id === r._id)));
      return next.filter(hasCells);
    });

  const remove = async (row: Row) => {
    setDrafts(draftsRef.current.filter((x) => x._id !== row._id));
    if (!saved.some((s) => s._id === row._id)) return;
    await change((current) => current.filter((s) => s._id !== row._id)).catch(() => undefined);
  };

  const move = async (rowId: string, delta: -1 | 1) => {
    await change((current) => {
      const i = current.findIndex((r) => r._id === rowId);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= current.length) return current;
      const next = [...current];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    }).catch(() => undefined);
  };

  const id = p.idBase;
  return (
    <div className="rows-field">
      {rows.length > 0 && (
        <div className="rows-wrap">
          <table className="rows-table" data-testid={`rows-${id}`}>
            <thead>
              <tr>
                {cfg.columns.map((c) => <th key={c.key} scope="col" title={c.help}>{c.label}</th>)}
                <th><span className="sr-only">Row actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <Fragment key={row._id}>
                  <tr data-testid={`row-${id}-${i}`}>
                    {cfg.columns.map((col) => {
                      const cellId = `${id}-${i}-${col.key}`;
                      const cell = row[col.key] as FieldValue | undefined;
                      if (col.kind === 'rows') {
                        const n = Array.isArray(cell?.v) ? (cell.v as Row[]).length : 0;
                        const key = `${row._id}:${col.key}`;
                        return (
                          <td key={col.key} data-testid={`cell-${cellId}`}>
                            <button type="button" className="btn btn-quiet" data-testid={`expand-${cellId}`} aria-expanded={Boolean(expanded[key])}
                              onClick={() => setExpanded((e) => ({ ...e, [key]: !e[key] }))}>
                              {n === 0 ? 'Add' : `${n} ${n === 1 ? 'entry' : 'entries'}`} {expanded[key] ? '▾' : '▸'}
                            </button>
                          </td>
                        );
                      }
                      return (
                        <td key={col.key} data-testid={`cell-${cellId}`}>
                          <FieldEditor
                            def={col}
                            value={cell}
                            onChange={(v) => updateCell(row._id, col.key, v)}
                            typeKey={p.typeKey}
                            card={p.card}
                            row={row}
                            units={p.units}
                            idBase={cellId}
                            compact
                          />
                          {col.kind !== 'computed' && i < saved.length && (
                            <FieldCites cardId={p.card.id} at={{ field: citeField, rowPath: `${rowPrefix}${row._id}`, column: col.key }}
                              cites={cell?.cites} label={col.label} idBase={cellId} {...(cell?.imported ? { imported: cell.imported } : {})} />
                          )}
                        </td>
                      );
                    })}
                    <td className="row-tools">
                      <button type="button" className="btn btn-quiet" data-testid={`move-up-${id}-${i}`} aria-label={`Move row ${i + 1} up`}
                        disabled={i === 0 || i >= saved.length} onClick={() => void move(row._id, -1)}>↑</button>
                      <button type="button" className="btn btn-quiet" data-testid={`move-down-${id}-${i}`} aria-label={`Move row ${i + 1} down`}
                        disabled={i >= saved.length - 1} onClick={() => void move(row._id, 1)}>↓</button>
                      <button type="button" className="btn btn-quiet btn-danger" data-testid={`remove-row-${id}-${i}`} aria-label={`Remove row ${i + 1}`}
                        onClick={() => void remove(row)}>Remove</button>
                    </td>
                  </tr>
                  {nestedCols
                    .filter((col) => expanded[`${row._id}:${col.key}`])
                    .map((col) => (
                      <tr key={`${row._id}:${col.key}`}>
                        <td colSpan={cfg.columns.length + 1} className="rows-nested">
                          <div className="field-row-label">{col.label}</div>
                          <RowsField
                            def={col}
                            value={row[col.key] as FieldValue | undefined}
                            onChange={(v) => updateCell(row._id, col.key, v)}
                            typeKey={p.typeKey}
                            card={p.card}
                            units={p.units}
                            idBase={`${id}-${i}-${col.key}`}
                            citeBase={{ field: citeField, rowPrefix: `${rowPrefix}${row._id}/${col.key}:` }}
                          />
                        </td>
                      </tr>
                    ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="rows-actions">
        <button type="button" className="btn" data-testid={`add-row-${id}`}
          onClick={() => setDrafts([...draftsRef.current, { _id: defaultIdGen() }])}>
          Add row
        </button>
      </div>
      {error && <p className="field-error" role="alert" data-testid={`field-error-${id}`}>{error}</p>}
    </div>
  );
}
