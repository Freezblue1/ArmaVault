import type { Card, FieldDef, FieldGroup, FieldValue } from '../../core/domain/types';
import type { UnitPrefs } from '../../core/units/prefs';
import { FieldEditor } from '../fields/FieldEditor';
import { computedValue } from '../fields/ComputedField';
import { FieldCites } from '../citations/citations';

export function isFieldEmpty(f: FieldDef, card: Card): boolean {
  if (f.kind === 'computed') return computedValue(f, card.data) === null;
  const v = card.data[f.key]?.v;
  return v === undefined || v === null; // a citation alone doesn't fill a field
}

export function Section(props: {
  group: FieldGroup;
  card: Card;
  units: UnitPrefs;
  hideEmpty: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onFieldChange: (key: string, value: FieldValue | undefined) => Promise<void>;
}) {
  const { group, card } = props;
  const fields = group.fields.filter((f) => !f.hidden);
  const filled = fields.filter((f) => !isFieldEmpty(f, card)).length;
  const visible = props.hideEmpty ? fields.filter((f) => !isFieldEmpty(f, card)) : fields;
  if (visible.length === 0) return null;
  const bodyId = `section-body-${group.key}`;

  return (
    <section className="section" data-testid={`section-${group.key}`} aria-labelledby={`section-title-${group.key}`}>
      <button
        type="button"
        className="section-head"
        id={`section-title-${group.key}`}
        aria-expanded={!props.collapsed}
        aria-controls={bodyId}
        onClick={props.onToggle}
      >
        <svg className="chev" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        {group.label}
        <span className="section-count">{filled} of {fields.length} filled</span>
      </button>
      {!props.collapsed && (
        <div className="section-body" id={bodyId}>
          {visible.map((f) => {
            const wide = f.kind === 'rows' || f.kind === 'rich_text';
            return (
              <div key={f.key} className={`field-row${wide ? ' wide' : ''}`} data-testid={`field-${f.key}`}>
                <div className="field-row-label" title={f.help}>{f.label}</div>
                <div>
                  <FieldEditor
                    def={f}
                    value={card.data[f.key]}
                    onChange={(v) => props.onFieldChange(f.key, v)}
                    typeKey={card.typeKey}
                    card={card}
                    units={props.units}
                    idBase={f.key}
                  />
                  {f.kind !== 'computed' && (
                    <FieldCites cardId={card.id} at={{ field: f.key }} cites={card.data[f.key]?.cites} label={f.label} idBase={f.key}
                      {...(card.data[f.key]?.imported ? { imported: card.data[f.key]!.imported } : {})} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
