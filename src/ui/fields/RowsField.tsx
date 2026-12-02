import { Fragment, useState } from 'react';
import type { FieldValue, Row, RowsConfig } from '../../core/domain/types';
import { defaultIdGen } from '../../core/ids';
import { FieldEditor } from './FieldEditor';
import { errorMessage, type FieldEditorProps } from './types';

const hasCells = (r: Row) => Object.keys(r).some((k) => k !== '_id');

/**
 * A table of structured rows (armament, armor zones, engagements…). Rows added with "Add row" stay
 * local until a cell is filled, since empty rows are not stored. Columns of kind "rows" open an
 * indented sub-table under their row.
 */
export function RowsField(p: FieldEditorProps) {
  const cfg = p.def.config as RowsConfig;
  const saved = (p.value?.v as Row[] | undefined) ?? [];
  const [drafts, setDrafts] = useState<Row[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const rows = [...saved, ...drafts.filter((d) => !saved.some((s) => s._id === d._id))];
  const nestedCols = cfg.columns.filter((c) => c.kind === 'rows');

  const save = async (next: Row[]) => {
    try {
      setError(null);
      await p.onChange(next.length ? { ...p.value, v: next } : undefined);
    } catch (err) {
      setError(errorMessage(err));
      throw err;
    }
  };

  const updateCell = async (rowId: string, colKey: string, v: FieldValue | undefined) => {
    const next = rows.map((r) => {
      if (r._id !== rowId) return r;
      const copy: Row = { ...r };
      if (v === undefined) delete copy[colKey];
      else copy[colKey] = v;
      return copy;
    });
    // Keep unsaved rows locally until the saved value includes them, so they never blink out.
    setDrafts(next.filter((r) => !saved.some((s) => s._id === r._id)));
    await save(next.filter(hasCells));
  };

  const remove = async (row: Row) => {
    setDrafts((d) => d.filter((x) => x._id !== row._id));
    if (!saved.some((s) => s._id === row._id)) return;
    await save(saved.filter((s) => s._id !== row._id)).catch(() => undefined);
  };

  const move = async (index: number, delta: -1 | 1) => {
    const j = index + delta;
    if (index >= saved.length || j < 0 || j >= saved.length) return;
    const next = [...saved];
    [next[index], next[j]] = [next[j]!, next[index]!];
    await save(next).catch(() => undefined);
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
                            unitSystem={p.unitSystem}
                            idBase={cellId}
                            compact
                          />
                        </td>
                      );
                    })}
                    <td className="row-tools">
                      <button type="button" className="btn btn-quiet" data-testid={`move-up-${id}-${i}`} aria-label={`Move row ${i + 1} up`}
                        disabled={i === 0 || i >= saved.length} onClick={() => void move(i, -1)}>↑</button>
                      <button type="button" className="btn btn-quiet" data-testid={`move-down-${id}-${i}`} aria-label={`Move row ${i + 1} down`}
                        disabled={i >= saved.length - 1} onClick={() => void move(i, 1)}>↓</button>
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
                            unitSystem={p.unitSystem}
                            idBase={`${id}-${i}-${col.key}`}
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
          onClick={() => setDrafts((d) => [...d, { _id: defaultIdGen() }])}>
          Add row
        </button>
      </div>
      {error && <p className="field-error" role="alert" data-testid={`field-error-${id}`}>{error}</p>}
    </div>
  );
}
