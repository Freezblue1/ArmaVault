import { useState } from 'react';
import { Link } from 'react-router';
import type { ComparisonModel } from '../../core/compare/build';
import type { CompareData } from '../../core/compare/load';
import { MAX_COMPARED } from '../../core/repo';
import { AddCardColumn } from './AddCardColumn';

/** Cards side by side: a sticky label column, one column per card, the best value marked per row. */
export function CompareTable(props: {
  data: CompareData;
  model: ComparisonModel;
  onRemove: (id: string) => void;
  onAdd: (id: string) => void;
  focusAdd: boolean;
  /** Saved comparisons keep at least one card: its × is disabled then. */
  keepLast?: boolean;
}) {
  const { cards, types, choiceLabels } = props.data;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setCollapsed((s) => {
    const next = new Set(s);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const canAdd = cards.length < MAX_COMPARED;
  const span = cards.length + 1 + (canAdd ? 1 : 0);

  return (
    <div className="compare-scroll">
      <table className="compare-table">
        <thead>
          <tr>
            <th className="compare-corner" scope="col"><span className="visually-hidden">Spec</span></th>
            {cards.map((card) => {
              const deleted = card.deletedAt !== null;
              const nation = (card.data.nations?.v as string[] | undefined)?.[0];
              return (
                <th key={card.id} scope="col" className={`compare-head${deleted ? ' deleted' : ''}`} data-testid={`compare-col-${card.id}`}
                  {...(deleted ? { 'data-deleted': 'true' } : {})}>
                  {card.cover && <img className="compare-cover" src={card.cover.thumb} alt="" />}
                  <Link to={`/card/${card.id}`} className="compare-name">{card.name}{deleted ? ' (deleted)' : ''}</Link>
                  <span className="compare-meta">
                    {types[card.typeKey]?.name}
                    {nation && ` · ${choiceLabels.nations?.[nation] ?? nation}`}
                  </span>
                  <button type="button" className="btn btn-quiet compare-remove" data-testid={`compare-remove-${card.id}`}
                    aria-label={`Remove ${card.name}`} onClick={() => props.onRemove(card.id)}
                    {...(props.keepLast && cards.length === 1
                      ? { disabled: true, title: 'A saved comparison keeps at least one card; delete it instead' }
                      : {})}>×</button>
                </th>
              );
            })}
            {canAdd && (
              <th scope="col" className="compare-head compare-add-col">
                <AddCardColumn exclude={cards.map((c) => c.id)} onAdd={props.onAdd} autoFocus={props.focusAdd} />
              </th>
            )}
          </tr>
        </thead>
        {props.model.sections.map((section) => {
          const closed = collapsed.has(section.key);
          return (
            <tbody key={section.key} data-testid={`compare-section-${section.key}`}>
              <tr className="compare-section">
                <th colSpan={span} scope="colgroup">
                  <button type="button" className="compare-section-toggle" aria-expanded={!closed} onClick={() => toggle(section.key)}>
                    {closed ? '▸' : '▾'} {section.label}
                  </button>
                </th>
              </tr>
              {!closed && section.rows.map((row) => (
                <tr key={row.key} data-testid={`compare-row-${row.key}`}>
                  <th scope="row" className="compare-label">{row.label}</th>
                  {row.cells.map((cell, i) => (
                    <td key={cards[i]?.id ?? i} className={cell.best ? 'compare-cell best' : 'compare-cell'}
                      data-testid={`compare-cell-${row.key}-${i}`} {...(cell.best ? { 'data-best': 'true' } : {})}>
                      {cell.text === null ? <span className="compare-empty">—</span>
                        : cell.linkId ? <Link to={`/card/${cell.linkId}`}>{cell.text}</Link>
                        : <span>{cell.text}</span>}
                      {cell.best && <span className="best-mark" role="img" aria-label="Best">★</span>}
                      {cell.detail && <span className="compare-detail">{cell.detail}</span>}
                    </td>
                  ))}
                  {canAdd && <td className="compare-cell compare-add-col" />}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
