import type { CalculatorKey, CardData, FieldValue, Row } from '../domain/types';

export const STANDARD_GRAVITY = 9.80665;

export type CalcContext = { data: CardData; row?: Row };
export type Calculator = (ctx: CalcContext, inputs: Record<string, string>) => number | null;

const positive = (x: number | null | undefined): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x > 0;

/** Thickness / cos(angle from vertical). Null when inputs are missing, negative, or θ ≥ 90°. */
export function effectiveArmor(thicknessM: number, angleDeg: number, ref: 'vertical' | 'horizontal'): number | null {
  if (!positive(thicknessM) || !Number.isFinite(angleDeg) || angleDeg < 0) return null;
  const fromVertical = ref === 'horizontal' ? 90 - angleDeg : angleDeg;
  if (fromVertical < 0 || fromVertical >= 90) return null;
  return thicknessM / Math.cos((fromVertical * Math.PI) / 180);
}

/** W/kg. */
export function powerToWeight(totalPowerW: number, massKg: number): number | null {
  return positive(totalPowerW) && positive(massKg) ? totalPowerW / massKg : null;
}

/** kg/m². */
export function wingLoading(massKg: number, wingAreaM2: number): number | null {
  return positive(massKg) && positive(wingAreaM2) ? massKg / wingAreaM2 : null;
}

/** Dimensionless thrust / weight, with standard gravity. */
export function thrustToWeight(totalThrustN: number, massKg: number): number | null {
  return positive(totalThrustN) && positive(massKg) ? totalThrustN / (massKg * STANDARD_GRAVITY) : null;
}

function num(fv: FieldValue | string | undefined): number | undefined {
  if (fv === undefined || typeof fv === 'string') return undefined;
  return typeof fv.v === 'number' ? fv.v : undefined;
}

function str(fv: FieldValue | string | undefined): string | undefined {
  if (fv === undefined || typeof fv === 'string') return undefined;
  return typeof fv.v === 'string' ? fv.v : undefined;
}

function rows(data: CardData, key: string | undefined): Row[] {
  if (!key) return [];
  const v = data[key]?.v;
  return Array.isArray(v) ? (v as Row[]) : [];
}

/** Σ row[column] × (row.count ?? 1), or undefined when no row has the column. */
function sumRows(list: Row[], pick: (r: Row) => number | undefined): number | undefined {
  let total: number | undefined;
  for (const r of list) {
    const each = pick(r);
    if (each === undefined) continue;
    total = (total ?? 0) + each * (num(r.count) ?? 1);
  }
  return total;
}

export const CALCULATORS: Record<CalculatorKey, Calculator> = {
  effectiveArmor: ({ row }, inputs) => {
    if (!row) return null;
    const t = num(row[inputs.thickness ?? '']);
    const a = num(row[inputs.angle ?? '']);
    if (t === undefined || a === undefined) return null;
    const ref = str(row[inputs.angleRef ?? '']) === 'horizontal' ? 'horizontal' : 'vertical';
    return effectiveArmor(t, a, ref);
  },
  powerToWeight: ({ data }, inputs) => {
    const power = sumRows(rows(data, inputs.engines), (r) => num(r.power_each));
    const mass = num(data[inputs.mass ?? '']);
    return power === undefined || mass === undefined ? null : powerToWeight(power, mass);
  },
  wingLoading: ({ data }, inputs) => {
    const mass = num(data[inputs.mass ?? '']);
    const area = num(data[inputs.wingArea ?? '']);
    return mass === undefined || area === undefined ? null : wingLoading(mass, area);
  },
  thrustToWeight: ({ data }, inputs) => {
    const thrust = sumRows(rows(data, inputs.engines), (r) => num(r.thrust_ab_each) ?? num(r.thrust_dry_each));
    const mass = num(data[inputs.mass ?? '']);
    return thrust === undefined || mass === undefined ? null : thrustToWeight(thrust, mass);
  },
};
