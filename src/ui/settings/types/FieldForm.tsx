import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  isNumberConfig, isRowsConfig, type ChoiceConfig, type ColumnDef, type FieldConfig, type FieldDef, type FieldKind,
  type Quantity, type ReferenceConfig, type TextConfig,
} from '../../../core/domain/types';
import { UNITS, unitLabel } from '../../../core/units/units';
import { defaultPrecision, defaultUnits } from '../../../core/units/prefs';
import { useRepos } from '../../repo-context';
import { useCardTypes } from '../../queries';
import { kindSummary } from './FieldList';
import { useEdit } from './useEdit';

type NewKind = Exclude<FieldKind, 'computed'>;

export const KIND_OPTIONS: { value: NewKind; label: string }[] = [
  { value: 'text', label: 'Text' }, { value: 'rich_text', label: 'Long text' }, { value: 'number', label: 'Number' },
  { value: 'range', label: 'Range' }, { value: 'date', label: 'Date' }, { value: 'choice', label: 'Choice' },
  { value: 'reference', label: 'Link to card' }, { value: 'rows', label: 'Table' },
];

/** What a number can measure, in the order the spec lists them (§7.2). */
export const QUANTITY_OPTIONS: { value: Quantity; label: string }[] = [
  { value: 'length', label: 'Length' }, { value: 'mass', label: 'Mass' }, { value: 'power', label: 'Power' },
  { value: 'force', label: 'Thrust (force)' }, { value: 'speed', label: 'Speed' }, { value: 'climb_rate', label: 'Climb rate' },
  { value: 'velocity', label: 'Velocity' }, { value: 'pressure', label: 'Pressure' }, { value: 'area', label: 'Area' },
  { value: 'volume', label: 'Volume' }, { value: 'angle', label: 'Angle' }, { value: 'rate_of_fire', label: 'Rate of fire' },
  { value: 'torque', label: 'Torque' }, { value: 'fuel_consumption', label: 'Fuel consumption' }, { value: 'percent', label: 'Percent' },
  { value: 'time', label: 'Time' }, { value: 'count', label: 'Count' },
];

/** Display units that suit a quantity: its presets first, then every unit of that quantity. */
function unitOptions(q: Quantity): string[] {
  const d = defaultUnits(q);
  return [...new Set([d.metric, d.imperial, ...Object.entries(UNITS).filter(([, u]) => u.quantity === q).map(([k]) => k)])];
}
const unitName = (k: string) => unitLabel(k) || 'none';
const NEW_LIST = '__new';

/** One table column while editing; `key` is empty for a new column. */
type ColumnDraft = { key: string; label: string; kind: NewKind; quantity: Quantity; list: string; target: string; existing?: ColumnDef };

const draftOf = (c: ColumnDef): ColumnDraft => ({
  key: c.key, label: c.label, kind: c.kind === 'computed' ? 'number' : c.kind, existing: c,
  quantity: isNumberConfig(c.config) ? c.config.quantity : 'length',
  list: (c.config as ChoiceConfig).list ?? '',
  target: (c.config as ReferenceConfig).targetTypes?.[0] ?? '',
});

function columnConfig(c: ColumnDraft): FieldConfig {
  switch (c.kind) {
    case 'number':
    case 'range':
      return { quantity: c.quantity, unit: defaultUnits(c.quantity) };
    case 'choice':
      return { list: c.list };
    case 'reference':
      return { targetTypes: c.target ? [c.target] : [] };
    default:
      return {};
  }
}

/** The nested column editor of an owner-made table: any kind except Table (spec §7.2). */
function ColumnsEditor(props: { columns: ColumnDraft[]; onChange: (c: ColumnDraft[]) => void; deleted: ColumnDef[]; onRestore: (c: ColumnDef) => void }) {
  const types = useCardTypes().data ?? [];
  const repos = useRepos();
  const lists = useQuery({ queryKey: ['choices', 'lists'], queryFn: () => repos.choices.lists() });
  const set = (i: number, patch: Partial<ColumnDraft>) => props.onChange(props.columns.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <fieldset className="form-field columns-editor" data-testid="field-columns">
      <legend>Columns</legend>
      {props.columns.map((c, i) => (
        <div key={c.key || `new-${i}`} className="column-row">
          <input className="input" data-testid={`column-${i}-label`} aria-label={`Column ${i + 1} name`} placeholder="Column name"
            value={c.label} onChange={(e) => set(i, { label: e.target.value })} />
          {c.existing ? <span className="hint">{KIND_OPTIONS.find((k) => k.value === c.kind)?.label}</span> : (
            <select className="input" data-testid={`column-${i}-kind`} aria-label={`Column ${i + 1} kind`} value={c.kind}
              onChange={(e) => set(i, { kind: e.target.value as NewKind })}>
              {KIND_OPTIONS.filter((k) => k.value !== 'rows').map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          )}
          {!c.existing && (c.kind === 'number' || c.kind === 'range') && (
            <select className="input" aria-label={`Column ${i + 1} measures`} value={c.quantity} onChange={(e) => set(i, { quantity: e.target.value as Quantity })}>
              {QUANTITY_OPTIONS.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
            </select>
          )}
          {!c.existing && c.kind === 'choice' && (
            <select className="input" aria-label={`Column ${i + 1} list`} value={c.list} onChange={(e) => set(i, { list: e.target.value })}>
              <option value="">Pick a list…</option>
              {(lists.data ?? []).map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
            </select>
          )}
          {!c.existing && c.kind === 'reference' && (
            <select className="input" aria-label={`Column ${i + 1} links to`} value={c.target} onChange={(e) => set(i, { target: e.target.value })}>
              <option value="">Links to…</option>
              {types.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            </select>
          )}
          <button type="button" className="btn btn-quiet btn-icon btn-danger" data-testid={`remove-column-${i}`} aria-label={`Remove column ${i + 1}`}
            onClick={() => props.onChange(props.columns.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button type="button" className="btn btn-quiet" data-testid="add-column"
        onClick={() => props.onChange([...props.columns, { key: '', label: '', kind: 'text', quantity: 'length', list: '', target: '' }])}>
        + Add column
      </button>
      {props.deleted.length > 0 && (
        <div className="deleted-columns" data-testid="deleted-columns">
          <span className="hint">Deleted columns (values kept)</span>
          {props.deleted.map((c) => (
            <div key={c.key} className="column-row">
              <span>{c.label}</span>
              <button type="button" className="btn btn-quiet" data-testid={`restore-column-${c.key}`} onClick={() => props.onRestore(c)}>Restore</button>
            </div>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/**
 * Adds a field to a section, or edits one (spec §7.2). Kind and what a number measures are fixed once
 * a field exists; built-in fields only take a new label.
 */
export function FieldForm(props: { groupKey: string; field: FieldDef | null; onDone: () => void }) {
  const { field } = props;
  const repos = useRepos();
  const types = useCardTypes().data ?? [];
  const lists = useQuery({ queryKey: ['choices', 'lists'], queryFn: () => repos.choices.lists() });
  const { run, error } = useEdit();
  const builtin = field?.isBuiltin ?? false;
  const cfg = (field?.config ?? {}) as Partial<TextConfig & ChoiceConfig & ReferenceConfig> & { quantity?: Quantity; unit?: { metric: string; imperial: string }; precision?: number; better?: 'higher' | 'lower' };

  const [label, setLabel] = useState(field?.label ?? '');
  const [kind, setKind] = useState<NewKind>(field && field.kind !== 'computed' ? field.kind : 'text');
  const [multi, setMulti] = useState(Boolean(cfg.multi));
  const [quantity, setQuantity] = useState<Quantity | ''>(cfg.quantity ?? '');
  const [unitMetric, setUnitMetric] = useState(cfg.unit?.metric ?? '');
  const [unitImperial, setUnitImperial] = useState(cfg.unit?.imperial ?? '');
  const [precision, setPrecision] = useState(cfg.precision !== undefined ? String(cfg.precision) : '');
  const [better, setBetter] = useState<'' | 'higher' | 'lower'>(cfg.better ?? '');
  const [list, setList] = useState(cfg.list ?? '');
  const [targets, setTargets] = useState<string[]>(cfg.targetTypes ?? []);
  const [quickCreate, setQuickCreate] = useState(Boolean(cfg.quickCreate));
  const [columns, setColumns] = useState<ColumnDraft[]>(field && isRowsConfig(field.config) ? field.config.columns.map(draftOf) : []);
  const [deletedColumns, setDeletedColumns] = useState<ColumnDef[]>(field && isRowsConfig(field.config) ? (field.config.deletedColumns ?? []) : []);
  const restoreColumn = (c: ColumnDef) => {
    setDeletedColumns((d) => d.filter((x) => x.key !== c.key));
    setColumns((cs) => [...cs, draftOf(c)]);
  };
  const [help, setHelp] = useState(field?.help ?? '');

  const isNumber = kind === 'number' || kind === 'range';
  const pickQuantity = (q: Quantity | '') => {
    setQuantity(q);
    if (!q) return;
    const d = defaultUnits(q);
    setUnitMetric(d.metric);
    setUnitImperial(d.imperial);
    setPrecision(String(defaultPrecision(q)));
  };
  const listName = (k: string) => lists.data?.find((l) => l.key === k)?.name ?? k;
  const typeName = (k: string) => types.find((t) => t.key === k)?.name ?? k;
  const cols = (): ColumnDef[] => columns.map((c) => ({
    key: c.key, label: c.label, kind: c.kind, config: c.existing ? c.existing.config : columnConfig(c),
  }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(async () => {
      if (field && builtin) {
        await repos.typeEdit.updateField(field.id, { label });
        return;
      }
      const prec = precision.trim() === '' ? undefined : Number(precision);
      if (field) {
        const config: Record<string, unknown> = {};
        if (isNumber) Object.assign(config, { unit: { metric: unitMetric, imperial: unitImperial }, precision: prec, better: better || undefined });
        if (kind === 'reference') Object.assign(config, { targetTypes: targets, quickCreate });
        if (kind === 'rows') config.columns = cols();
        await repos.typeEdit.updateField(field.id, { label, help, ...(Object.keys(config).length ? { config } : {}) });
        return;
      }
      let config: FieldConfig;
      switch (kind) {
        case 'number':
        case 'range':
          if (!quantity) throw new Error('Choose what the number measures');
          config = {
            quantity, unit: { metric: unitMetric || defaultUnits(quantity).metric, imperial: unitImperial || defaultUnits(quantity).imperial },
            ...(prec !== undefined && Number.isFinite(prec) ? { precision: prec } : {}), ...(better ? { better } : {}),
          };
          break;
        case 'choice': {
          let key = list;
          if (key === NEW_LIST) key = await repos.choices.createList(label);
          if (!key) throw new Error('Choose a choice list');
          config = { list: key, ...(multi ? { multi: true } : {}) };
          break;
        }
        case 'reference':
          config = { targetTypes: targets, ...(multi ? { multi: true } : {}), ...(quickCreate ? { quickCreate: true } : {}) };
          break;
        case 'rows':
          if (!columns.length) throw new Error('Add at least one column');
          config = { columns: cols() };
          break;
        case 'text':
          config = multi ? { multi: true } : {};
          break;
        default:
          config = {};
      }
      await repos.typeEdit.addField(props.groupKey, { label, kind, config, ...(help.trim() ? { help: help.trim() } : {}) });
    });
    if (ok) props.onDone();
  };

  return (
    <form className="field-form" data-testid="field-form" aria-label={field ? `Edit ${field.label}` : 'New field'} onSubmit={(e) => void save(e)}>
      <h3 className="panel-title">{field ? `Edit “${field.label}”` : 'New field'}</h3>
      <label className="form-field"><span>Label</span>
        <input className="input" data-testid="field-label" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      {field ? (
        <p className="form-field"><span className="hint">Kind</span> {kindSummary(field, listName, typeName)}
          {builtin && <span className="hint"> — built-in fields keep their settings; you can rename and hide them.</span>}
        </p>
      ) : (
        <label className="form-field"><span>Kind</span>
          <select className="input" data-testid="field-kind" value={kind} onChange={(e) => setKind(e.target.value as NewKind)}>
            {KIND_OPTIONS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
      )}
      {!builtin && (
        <>
          {!field && (kind === 'text' || kind === 'choice' || kind === 'reference') && (
            <label className="check-row">
              <input type="checkbox" data-testid="field-multi" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Allow several
            </label>
          )}
          {isNumber && (
            <>
              {!field && (
                <label className="form-field"><span>Measures</span>
                  <select className="input" data-testid="field-quantity" value={quantity} onChange={(e) => pickQuantity(e.target.value as Quantity | '')}>
                    <option value="">Choose…</option>
                    {QUANTITY_OPTIONS.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                  </select>
                </label>
              )}
              {quantity && (
                <div className="form-grid">
                  <label className="form-field"><span>Metric unit</span>
                    <select className="input" data-testid="field-unit-metric" value={unitMetric} onChange={(e) => setUnitMetric(e.target.value)}>
                      {unitOptions(quantity).map((u) => <option key={u} value={u}>{unitName(u)}</option>)}
                    </select>
                  </label>
                  <label className="form-field"><span>Imperial unit</span>
                    <select className="input" data-testid="field-unit-imperial" value={unitImperial} onChange={(e) => setUnitImperial(e.target.value)}>
                      {unitOptions(quantity).map((u) => <option key={u} value={u}>{unitName(u)}</option>)}
                    </select>
                  </label>
                </div>
              )}
              <div className="form-grid">
                <label className="form-field"><span>Decimals shown</span>
                  <input className="input" type="number" min={0} max={6} data-testid="field-precision" value={precision} onChange={(e) => setPrecision(e.target.value)} />
                </label>
                <label className="form-field"><span>Better is</span>
                  <select className="input" data-testid="field-better" value={better} onChange={(e) => setBetter(e.target.value as typeof better)}>
                    <option value="">Neither</option>
                    <option value="higher">Higher</option>
                    <option value="lower">Lower</option>
                  </select>
                </label>
              </div>
            </>
          )}
          {kind === 'choice' && !field && (
            <label className="form-field"><span>List</span>
              <select className="input" data-testid="field-list" value={list} onChange={(e) => setList(e.target.value)}>
                <option value="">Pick a list…</option>
                <option value={NEW_LIST}>New list…</option>
                {(lists.data ?? []).map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
              </select>
            </label>
          )}
          {kind === 'choice' && list === NEW_LIST && <p className="hint">A new list named “{label.trim() || 'after the field'}” is created; new choices can be typed straight into cards.</p>}
          {kind === 'reference' && (
            <fieldset className="form-field"><legend>Links to</legend>
              <div className="check-grid">
                {types.map((t) => (
                  <label key={t.key} className="check-row">
                    <input type="checkbox" data-testid={`field-targets-${t.key}`} checked={targets.includes(t.key)}
                      onChange={(e) => setTargets(e.target.checked ? [...targets, t.key] : targets.filter((x) => x !== t.key))} />
                    {t.name}
                  </label>
                ))}
              </div>
              <label className="check-row">
                <input type="checkbox" data-testid="field-quick-create" checked={quickCreate} onChange={(e) => setQuickCreate(e.target.checked)} />
                Create a card when the name is new
              </label>
            </fieldset>
          )}
          {kind === 'rows' && <ColumnsEditor columns={columns} onChange={setColumns} deleted={deletedColumns} onRestore={restoreColumn} />}
          <label className="form-field"><span>Help (optional)</span>
            <input className="input" data-testid="field-help" value={help} placeholder="One line shown on the card" onChange={(e) => setHelp(e.target.value)} />
          </label>
        </>
      )}
      {error && <p className="field-error" role="alert" data-testid="field-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        <button type="submit" className="btn btn-primary" data-testid="field-save" disabled={!label.trim()}>{field ? 'Save' : 'Add field'}</button>
      </div>
    </form>
  );
}
