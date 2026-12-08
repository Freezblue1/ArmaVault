import { useCallback } from 'react';
import { formatFuzzy, parseFuzzy } from '../../core/domain/fuzzy-date';
import type { FieldValue, FuzzyDate, NumberConfig } from '../../core/domain/types';
import { formatQuantity, parseNumberInput } from '../../core/units/format';
import { fromSI, toSI, unitLabel } from '../../core/units/units';
import { displayUnit } from '../../core/units/prefs';
import { InlineInput } from './InlineInput';
import type { FieldEditorProps } from './types';
import { useInlineEdit, type Parsed } from './useInlineEdit';

/** Plain number for the edit box, in display units, without separators. */
function editNumber(si: number, unit: string): string {
  const v = fromSI(si, unit);
  return String(Number(v.toPrecision(12)));
}

export function TextField(p: FieldEditorProps) {
  const format = useCallback((v: FieldValue | undefined) => (typeof v?.v === 'string' ? v.v : ''), []);
  const parse = useCallback((t: string): Parsed => ({ ok: true, value: t.trim() ? { v: t.trim() } : undefined }), []);
  const edit = useInlineEdit({ value: p.value, format, parse, onChange: p.onChange });
  return <InlineInput edit={edit} idBase={p.idBase} label={p.def.label} isEmpty={p.value === undefined} display={format(p.value)} />;
}

export function NumberField(p: FieldEditorProps) {
  const cfg = p.def.config as NumberConfig;
  const unit = displayUnit(cfg, p.units);
  const format = useCallback(
    (v: FieldValue | undefined) => (typeof v?.v === 'number' ? `${v.approx ? '~' : ''}${editNumber(v.v, unit)}` : ''),
    [unit],
  );
  const parse = useCallback(
    (t: string): Parsed => {
      if (!t.trim()) return { ok: true, value: undefined };
      const r = parseNumberInput(t);
      if ('error' in r) return { ok: false, error: r.error };
      const si = toSI(r.value, unit);
      if (cfg.min !== undefined && si < cfg.min) return { ok: false, error: `Must be at least ${cfg.min}` };
      return { ok: true, value: r.approx ? { v: si, approx: true } : { v: si } };
    },
    [unit, cfg.min],
  );
  const edit = useInlineEdit({ value: p.value, format, parse, onChange: p.onChange });
  const v = p.value?.v;
  const display = typeof v === 'number' ? `${p.value?.approx ? '~' : ''}${formatQuantity(v, unit, cfg.precision)}` : '';
  return (
    <InlineInput
      edit={edit} idBase={p.idBase} label={p.def.label} isEmpty={typeof v !== 'number'} display={display}
      hint="e.g. 1,347, or ~1300 if approximate"
      suffix={unitLabel(unit) ? <span className="unit">{unitLabel(unit)}</span> : null}
    />
  );
}

export function RangeField(p: FieldEditorProps) {
  const cfg = p.def.config as NumberConfig;
  const unit = displayUnit(cfg, p.units);
  const format = useCallback(
    (v: FieldValue | undefined) => {
      const r = v?.v as { min?: number; max?: number } | undefined;
      if (!r) return '';
      return `${r.min !== undefined ? editNumber(r.min, unit) : ''}–${r.max !== undefined ? editNumber(r.max, unit) : ''}`;
    },
    [unit],
  );
  const parse = useCallback(
    (t: string): Parsed => {
      if (!t.trim()) return { ok: true, value: undefined };
      const parts = t.split(/\s*(?:–|—|\bto\b|-(?=\s*\d|\s*$))\s*/);
      const read = (s: string | undefined) => {
        if (!s?.trim()) return undefined;
        const r = parseNumberInput(s);
        return 'error' in r ? null : toSI(r.value, unit);
      };
      const min = read(parts[0]);
      const max = parts.length > 1 ? read(parts[1]) : min;
      if (min === null || max === null) return { ok: false, error: 'Enter a range like 100–120' };
      if (min !== undefined && max !== undefined && min > max) return { ok: false, error: 'The first number must be the smaller one' };
      return { ok: true, value: { v: { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) } } };
    },
    [unit],
  );
  const edit = useInlineEdit({ value: p.value, format, parse, onChange: p.onChange });
  const r = p.value?.v as { min?: number; max?: number } | undefined;
  const fmt = (x: number | undefined) => (x === undefined ? '…' : formatQuantity(x, unit, cfg.precision).replace(` ${unitLabel(unit)}`, ''));
  const display = r ? `${fmt(r.min)} – ${fmt(r.max)} ${unitLabel(unit)}`.trim() : '';
  return (
    <InlineInput
      edit={edit} idBase={p.idBase} label={p.def.label} isEmpty={!r} display={display} hint="e.g. 100–120"
      suffix={<span className="unit">{unitLabel(unit)}</span>}
    />
  );
}

export function DateField(p: FieldEditorProps) {
  const format = useCallback((v: FieldValue | undefined) => {
    const d = v?.v as FuzzyDate | undefined;
    if (!d) return '';
    const iso = [String(d.y), d.m && String(d.m).padStart(2, '0'), d.d && String(d.d).padStart(2, '0')].filter(Boolean).join('-');
    return d.approx ? `c. ${iso}` : iso;
  }, []);
  const parse = useCallback((t: string): Parsed => {
    if (!t.trim()) return { ok: true, value: undefined };
    const d = parseFuzzy(t);
    return d ? { ok: true, value: { v: d } } : { ok: false, error: 'Enter a date like 1942, 1942-08, 1942-08-06 or c. 1942' };
  }, []);
  const edit = useInlineEdit({ value: p.value, format, parse, onChange: p.onChange });
  const d = p.value?.v as FuzzyDate | undefined;
  return (
    <InlineInput
      edit={edit} idBase={p.idBase} label={p.def.label} isEmpty={!d} display={d ? formatFuzzy(d) : ''}
      hint="1942, 1942-08, 1942-08-06 or c. 1942"
    />
  );
}
