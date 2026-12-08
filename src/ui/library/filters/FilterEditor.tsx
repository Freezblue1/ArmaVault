import { useState } from 'react';
import type { Condition } from '../../../core/search/query-types';
import { useCardTypes, useChoiceLabels, useCollections, useIndexedPaths, useTags, useUnitPrefs } from '../../queries';
import { displayUnit, unitSpec } from '../../../core/units/prefs';
import { CardPicker, CheckList, RangeInputs } from './pickers';
import { LISTS, PATHS, type FilterId } from './definitions';

type Props = { id: FilterId; initial?: Condition; types: string[]; onApply: (c: Condition) => void; onCancel: () => void };

const anyOfOf = (c: Condition | undefined): string[] => (c && 'anyOf' in c ? c.anyOf : []);
const rangeOf = (c: Condition | undefined) => (c?.kind === 'number' ? { min: c.min, max: c.max } : {});
const hasBound = (r: { min?: number; max?: number }) => r.min !== undefined || r.max !== undefined;

function Shell(props: { title: string; canApply: boolean; onApply: () => void; onCancel: () => void; children: React.ReactNode }) {
  return (
    <div className="popover filter-editor" data-testid="filter-editor" role="dialog" aria-label={props.title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') props.onCancel();
      }}>
      <h3 className="filter-title">{props.title}</h3>
      {props.children}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={props.onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" data-testid="filter-apply" disabled={!props.canApply} onClick={props.onApply}>Apply</button>
      </div>
    </div>
  );
}

function ChoiceEditor(props: Props & { title: string; paths: string[]; listKeys: { key: string; group?: string }[] }) {
  const labels = useChoiceLabels(props.listKeys.map((l) => l.key)).data ?? {};
  const [sel, setSel] = useState(anyOfOf(props.initial));
  const options = props.listKeys.flatMap((l) =>
    Object.entries(labels[l.key] ?? {}).map(([value, label]) => ({ value, label, ...(l.group ? { group: l.group } : {}) })));
  return (
    <Shell title={props.title} canApply={sel.length > 0} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: 'choice', paths: props.paths, anyOf: sel })}>
      <CheckList options={options} selected={sel} onChange={setSel} />
    </Shell>
  );
}

function YearsEditor(props: Props) {
  const init = props.initial?.kind === 'inService' ? props.initial : undefined;
  const [from, setFrom] = useState(String(init?.from ?? 1939));
  const [to, setTo] = useState(String(init?.to ?? 1945));
  const [protos, setProtos] = useState(Boolean(init?.includePrototypes));
  const f = Number(from);
  const t = Number(to);
  const valid = Number.isInteger(f) && Number.isInteger(t) && f >= 1800 && t >= f && t <= 2200;
  return (
    <Shell title="In service during" canApply={valid} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: 'inService', from: f, to: t, ...(protos ? { includePrototypes: true } : {}) })}>
      <div className="range-inputs">
        <label>From <input className="input" data-testid="in-service-from" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>to <input className="input" data-testid="in-service-to" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="year-sliders">
        <input type="range" min={1900} max={2030} value={Number.isFinite(f) ? f : 1939} aria-label="First year"
          onChange={(e) => setFrom(String(Math.min(Number(e.target.value), t || 2030)))} />
        <input type="range" min={1900} max={2030} value={Number.isFinite(t) ? t : 1945} aria-label="Last year"
          onChange={(e) => setTo(String(Math.max(Number(e.target.value), f || 1900)))} />
      </div>
      <label className="check-row">
        <input type="checkbox" data-testid="include-prototypes" checked={protos} onChange={(e) => setProtos(e.target.checked)} />
        Include prototypes that never entered service
      </label>
      {!valid && <p className="field-error">Enter two years, the first no later than the second.</p>}
    </Shell>
  );
}

function NumberEditor(props: Props & { title: string; paths: string[]; metricUnit: string }) {
  const unit = displayUnit(unitSpec(props.metricUnit), useUnitPrefs());
  const [r, setR] = useState<{ min?: number; max?: number }>(rangeOf(props.initial));
  return (
    <Shell title={props.title} canApply={hasBound(r)} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: 'number', paths: props.paths, ...r })}>
      <RangeInputs unit={unit} {...r} onChange={setR} />
    </Shell>
  );
}

function ArmorEditor(props: Props) {
  const zones = useChoiceLabels(['armor_zones']).data?.armor_zones ?? {};
  const unit = displayUnit(unitSpec('mm'), useUnitPrefs());
  const init = props.initial?.kind === 'row' ? props.initial : undefined;
  const initZone = init?.where.find((w) => w.kind === 'choice');
  const initNum = init?.where.find((w) => w.kind === 'number');
  const [zone, setZone] = useState(anyOfOf(initZone)[0] ?? 'hull_upper_front');
  const [measure, setMeasure] = useState(initNum && initNum.kind === 'number' && initNum.paths[0] === 'thickness' ? 'thickness' : 'effective');
  const [r, setR] = useState<{ min?: number; max?: number }>(rangeOf(initNum));
  return (
    <Shell title="Armor" canApply={hasBound(r)} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: 'row', rows: 'armor', where: [
        { kind: 'choice', paths: ['zone'], anyOf: [zone] }, { kind: 'number', paths: [measure], ...r },
      ] })}>
      <label className="field-label" htmlFor="armor-zone">Zone</label>
      <select id="armor-zone" className="input" data-testid="armor-zone" value={zone} onChange={(e) => setZone(e.target.value)}>
        {Object.entries(zones).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <fieldset className="radio-row">
        <legend className="field-label">Compare</legend>
        <label><input type="radio" name="armor-measure" checked={measure === 'effective'} onChange={() => setMeasure('effective')} /> Effective (angle included)</label>
        <label><input type="radio" name="armor-measure" checked={measure === 'thickness'} onChange={() => setMeasure('thickness')} /> Physical thickness</label>
      </fieldset>
      <RangeInputs unit={unit} {...r} onChange={setR} />
    </Shell>
  );
}

function ConflictEditor(props: Props) {
  const outcomes = useChoiceLabels(['outcomes']).data?.outcomes ?? {};
  const init = props.initial?.kind === 'row' ? props.initial : undefined;
  const [ids, setIds] = useState(anyOfOf(init?.where.find((w) => w.kind === 'ref')));
  const [outs, setOuts] = useState(anyOfOf(init?.where.find((w) => w.kind === 'choice')));
  return (
    <Shell title="Conflict / outcome" canApply={ids.length > 0 || outs.length > 0} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: 'row', rows: 'engagements', where: [
        ...(ids.length ? [{ kind: 'ref' as const, paths: ['conflict'], anyOf: ids }] : []),
        ...(outs.length ? [{ kind: 'choice' as const, paths: ['outcome'], anyOf: outs }] : []),
      ] })}>
      <p className="hint">Choosing a war or campaign also matches the battles inside it.</p>
      <CardPicker typeKeys={['conflict']} selected={ids} onChange={setIds} />
      <div className="field-label">Outcome</div>
      <CheckList options={Object.entries(outcomes).map(([value, label]) => ({ value, label }))} selected={outs} onChange={setOuts} />
    </Shell>
  );
}

function RefEditor(props: Props & { title: string; paths: string[]; typeKeys: string[] }) {
  const [ids, setIds] = useState(anyOfOf(props.initial));
  return (
    <Shell title={props.title} canApply={ids.length > 0} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: 'ref', paths: props.paths, anyOf: ids })}>
      <CardPicker typeKeys={props.typeKeys} selected={ids} onChange={setIds} />
    </Shell>
  );
}

function ListEditor(props: Props & { title: string; kind: 'type' | 'tag' | 'collection'; options: { value: string; label: string }[] }) {
  const [sel, setSel] = useState(anyOfOf(props.initial));
  return (
    <Shell title={props.title} canApply={sel.length > 0} onCancel={props.onCancel}
      onApply={() => props.onApply({ kind: props.kind, anyOf: sel })}>
      {props.options.length ? <CheckList options={props.options} selected={sel} onChange={setSel} /> : <p className="hint">None yet.</p>}
    </Shell>
  );
}

function TextEditor(props: Props) {
  const [text, setText] = useState(props.initial?.kind === 'text' ? props.initial.query : '');
  return (
    <Shell title="Words" canApply={text.trim().length > 0} onCancel={props.onCancel} onApply={() => props.onApply({ kind: 'text', query: text.trim() })}>
      <input className="input" autoFocus aria-label="Words to find" placeholder="Words in names, notes, history…" value={text} onChange={(e) => setText(e.target.value)} />
    </Shell>
  );
}

function CustomEditor(props: Props) {
  const paths = (useIndexedPaths(props.types).data ?? []).slice().sort((a, b) => a.label.localeCompare(b.label));
  const units = useUnitPrefs();
  const initPath = props.initial && 'paths' in props.initial ? props.initial.paths[0] : undefined;
  const [path, setPath] = useState(initPath ?? '');
  const meta = paths.find((p) => p.path === path);
  const [r, setR] = useState<{ min?: number; max?: number }>(rangeOf(props.initial));
  const [sel, setSel] = useState(anyOfOf(props.initial));
  const [years, setYears] = useState(() => {
    const d = props.initial?.kind === 'date' ? props.initial : undefined;
    return { from: d?.from ? String(Math.floor(d.from / 10000)) : '', to: d?.to ? String(Math.floor(d.to / 10000)) : '' };
  });
  const listKeys = meta?.kind === 'choice' && meta.list ? (meta.list.startsWith('roles_') ? props.types.map((t) => `roles_${t}`) : [meta.list]) : [];
  const labels = useChoiceLabels(listKeys).data ?? {};
  const options = listKeys.flatMap((k) => Object.entries(labels[k] ?? {}).map(([value, label]) => ({ value, label })));

  const build = (): Condition | null => {
    if (!meta) return null;
    if (meta.kind === 'number') return hasBound(r) ? { kind: 'number', paths: [path], ...r } : null;
    if (meta.kind === 'choice') return sel.length ? { kind: 'choice', paths: [path], anyOf: sel } : null;
    if (meta.kind === 'ref') return sel.length ? { kind: 'ref', paths: [path], anyOf: sel } : null;
    const f = years.from ? Number(years.from) * 10000 + 101 : undefined;
    const t = years.to ? Number(years.to) * 10000 + 1231 : undefined;
    return f || t ? { kind: 'date', paths: [path], ...(f ? { from: f } : {}), ...(t ? { to: t } : {}) } : null;
  };
  const cond = build();
  return (
    <Shell title="Condition on any field" canApply={cond !== null} onCancel={props.onCancel} onApply={() => cond && props.onApply(cond)}>
      <select className="input" data-testid="custom-path" aria-label="Field" value={path}
        onChange={(e) => { setPath(e.target.value); setSel([]); setR({}); }}>
        <option value="">Choose a field…</option>
        {paths.map((p) => <option key={p.path} value={p.path}>{p.label}</option>)}
      </select>
      {meta?.kind === 'number' && <RangeInputs key={path} unit={meta.unit ? displayUnit({ quantity: meta.quantity ?? 'count', unit: meta.unit }, units) : 'count'} {...r} onChange={setR} />}
      {meta?.kind === 'choice' && <CheckList options={options} selected={sel} onChange={setSel} />}
      {meta?.kind === 'ref' && <CardPicker typeKeys={meta.targetTypes ?? []} selected={sel} onChange={setSel} />}
      {meta?.kind === 'date' && (
        <div className="range-inputs">
          <label>From year <input className="input" inputMode="numeric" value={years.from} onChange={(e) => setYears({ ...years, from: e.target.value })} /></label>
          <label>to <input className="input" inputMode="numeric" value={years.to} onChange={(e) => setYears({ ...years, to: e.target.value })} /></label>
        </div>
      )}
    </Shell>
  );
}

export function FilterEditor(props: Props) {
  const cardTypes = useCardTypes().data ?? [];
  const tags = useTags().data ?? [];
  const collections = useCollections().data ?? [];
  switch (props.id) {
    case 'type':
      return <ListEditor {...props} title="Card type" kind="type" options={cardTypes.map((t) => ({ value: t.key, label: t.name }))} />;
    case 'nation': case 'operator': case 'family': case 'era': case 'gunType':
      return <ChoiceEditor {...props} title={{ nation: 'Nation', operator: 'Operator', family: 'Family', era: 'Era / generation', gunType: 'Gun type' }[props.id]}
        paths={[...PATHS[props.id]]} listKeys={[{ key: LISTS[props.id]! }]} />;
    case 'role':
      return <ChoiceEditor {...props} title="Role" paths={[...PATHS.role]}
        listKeys={props.types.map((t) => ({ key: `roles_${t}`, group: cardTypes.find((c) => c.key === t)?.name ?? t }))} />;
    case 'inService':
      return <YearsEditor {...props} />;
    case 'caliber':
      return <NumberEditor {...props} title="Main gun caliber" paths={[...PATHS.caliber]} metricUnit="mm" />;
    case 'speed':
      return <NumberEditor {...props} title="Top speed" paths={[...PATHS.speed]} metricUnit="km_h" />;
    case 'gun':
      return <RefEditor {...props} title="Specific gun" paths={[...PATHS.gun]} typeKeys={['gun']} />;
    case 'armor':
      return <ArmorEditor {...props} />;
    case 'conflict':
      return <ConflictEditor {...props} />;
    case 'tags':
      return <ListEditor {...props} title="Tags" kind="tag" options={tags.map((t) => ({ value: t.id, label: t.name }))} />;
    case 'collections':
      return <ListEditor {...props} title="Collections" kind="collection" options={collections.map((c) => ({ value: c.id, label: c.name }))} />;
    case 'text':
      return <TextEditor {...props} />;
    case 'custom':
      return <CustomEditor {...props} />;
  }
}
