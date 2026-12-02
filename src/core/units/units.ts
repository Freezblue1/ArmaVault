import type { Quantity } from '../domain/types';

export type UnitDef = { label: string; quantity: Quantity; /** SI value = value × factor */ factor: number };

const u = (label: string, quantity: Quantity, factor: number): UnitDef => ({ label, quantity, factor });

/**
 * Display units. Values are stored in SI, except angles (degrees), wing loading (kg/m²)
 * and rate of fire (rounds/min), which are stored in those conventional units.
 */
export const UNITS: Record<string, UnitDef> = {
  mm: u('mm', 'length', 0.001),
  m: u('m', 'length', 1),
  km: u('km', 'length', 1000),
  in: u('in', 'length', 0.0254),
  ft: u('ft', 'length', 0.3048),
  mi: u('mi', 'length', 1609.344),
  kg: u('kg', 'mass', 1),
  t: u('t', 'mass', 1000),
  lb: u('lb', 'mass', 0.45359237),
  short_ton: u('short tons', 'mass', 907.18474),
  W: u('W', 'power', 1),
  kW: u('kW', 'power', 1000),
  hp_metric: u('hp', 'power', 735.49875),
  hp_mech: u('hp', 'power', 745.69987158227),
  N: u('N', 'force', 1),
  kN: u('kN', 'force', 1000),
  kgf: u('kgf', 'force', 9.80665),
  lbf: u('lbf', 'force', 4.4482216152605),
  m_s: u('m/s', 'speed', 1),
  km_h: u('km/h', 'speed', 1 / 3.6),
  mph: u('mph', 'speed', 0.44704),
  kn: u('kn', 'speed', 1852 / 3600),
  ft_min: u('ft/min', 'climb_rate', 0.00508),
  Pa: u('Pa', 'pressure', 1),
  kPa: u('kPa', 'pressure', 1000),
  kg_cm2: u('kg/cm²', 'pressure', 98066.5),
  psi: u('psi', 'pressure', 6894.757293168),
  m2: u('m²', 'area', 1),
  ft2: u('ft²', 'area', 0.09290304),
  m3: u('m³', 'volume', 1),
  L: u('L', 'volume', 0.001),
  gal_us: u('US gal', 'volume', 0.003785411784),
  deg: u('°', 'angle', 1),
  W_kg: u('W/kg', 'power_to_weight', 1),
  hp_t: u('hp/t', 'power_to_weight', 0.73549875),
  hp_short_ton: u('hp/short ton', 'power_to_weight', 745.69987158227 / 907.18474),
  kg_m2: u('kg/m²', 'wing_loading', 1),
  lb_ft2: u('lb/ft²', 'wing_loading', 4.88242763),
  rpm: u('rpm', 'rate_of_fire', 1),
  count: u('', 'count', 1),
};

function unit(key: string): UnitDef {
  const def = UNITS[key];
  if (!def) throw new Error(`Unknown unit: ${key}`);
  return def;
}

export function toSI(value: number, unitKey: string): number {
  return value * unit(unitKey).factor;
}

export function fromSI(si: number, unitKey: string): number {
  return si / unit(unitKey).factor;
}

export function unitLabel(unitKey: string): string {
  return unit(unitKey).label;
}
