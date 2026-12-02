import { fromSI, unitLabel } from './units';

/** Fewest decimals (max 6) that show `value` without visible rounding error. */
function autoPrecision(value: number): number {
  for (let p = 0; p <= 6; p++) {
    if (Math.abs(Number(value.toFixed(p)) - value) < 1e-9 * Math.max(1, Math.abs(value))) return p;
  }
  return 6;
}

/** Formats an SI value in the given display unit, e.g. "100.98 mm", "1,347". */
export function formatQuantity(si: number, unitKey: string, precision?: number): string {
  const value = fromSI(si, unitKey);
  const p = precision ?? autoPrecision(value);
  const text = value.toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });
  const label = unitLabel(unitKey);
  return label ? `${text} ${label}` : text;
}

/**
 * Parses what a person types into a number field. Accepts thousands separators
 * (commas or spaces), a decimal point, and a leading "~" / "c." / "ca." meaning approximate.
 */
export function parseNumberInput(input: string): { value: number; approx: boolean } | { error: string } {
  const m = /^\s*(~|c\.?|ca\.?)?\s*(.*?)\s*$/i.exec(input);
  const approx = Boolean(m?.[1]);
  const body = (m?.[2] ?? '').replace(/(?<=\d)[,\s](?=\d{3}(?:\D|$))/g, '');
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(body)) return { error: 'Enter a number, e.g. 1,347 or 75.5 (prefix ~ for approximate)' };
  return { value: Number(body), approx };
}
