import type { Quantity, UnitSystem } from '../domain/types';
import { UNITS, imperialOf } from './units';

export type OverridableQuantity = 'power' | 'speed' | 'force' | 'pressure';

/** How values are displayed: a unit system plus optional per-quantity units. */
export type UnitPrefs = { system: UnitSystem; overrides: Partial<Record<OverridableQuantity, string>> };

export const DEFAULT_UNIT_PREFS: UnitPrefs = { system: 'metric', overrides: {} };

/** Units the owner can pick per quantity, whatever the system (design §7). */
export const UNIT_OVERRIDES: Record<OverridableQuantity, string[]> = {
  power: ['hp_metric', 'hp_mech', 'kW'],
  speed: ['km_h', 'mph', 'kn'],
  force: ['kN', 'kgf', 'lbf'],
  pressure: ['kg_cm2', 'kPa', 'psi'],
};

const isOverridable = (q: string): q is OverridableQuantity => q in UNIT_OVERRIDES;

/** The unit a value with this config is shown and typed in. */
export function displayUnit(spec: { quantity: Quantity; unit: Record<UnitSystem, string> }, prefs: UnitPrefs): string {
  const override = isOverridable(spec.quantity) ? prefs.overrides[spec.quantity] : undefined;
  if (override) return override;
  if (spec.quantity === 'power_to_weight' && prefs.overrides.power === 'kW') return 'kW_t';
  return spec.unit[prefs.system];
}

/** Reads stored preferences, keeping only values the app knows. */
export function sanitizeUnitPrefs(x: unknown): UnitPrefs {
  if (typeof x !== 'object' || x === null) return DEFAULT_UNIT_PREFS;
  const { system, overrides } = x as { system?: unknown; overrides?: unknown };
  if (system !== 'metric' && system !== 'imperial') return DEFAULT_UNIT_PREFS;
  const out: UnitPrefs = { system, overrides: {} };
  if (typeof overrides === 'object' && overrides !== null) {
    for (const [q, unit] of Object.entries(overrides)) {
      if (isOverridable(q) && typeof unit === 'string' && UNIT_OVERRIDES[q].includes(unit)) out.overrides[q] = unit;
    }
  }
  return out;
}

/** A unit spec for a fixed metric display unit (for figures that are not fields, e.g. library tiles). */
export function unitSpec(metric: string): { quantity: Quantity; unit: Record<UnitSystem, string> } {
  const def = UNITS[metric];
  if (!def) throw new Error(`Unknown unit: ${metric}`);
  return { quantity: def.quantity, unit: { metric, imperial: imperialOf(metric) } };
}

const DEFAULT_UNITS: Record<Quantity, [string, string, number]> = {
  length: ['m', 'ft', 2], mass: ['kg', 'lb', 0], power: ['hp_metric', 'hp_mech', 0], force: ['kN', 'lbf', 1],
  speed: ['km_h', 'mph', 0], climb_rate: ['m_s', 'ft_min', 1], velocity: ['m_s', 'ft_s', 0], pressure: ['kg_cm2', 'psi', 2],
  area: ['m2', 'ft2', 1], volume: ['L', 'gal_us', 0], angle: ['deg', 'deg', 0], power_to_weight: ['hp_t', 'hp_short_ton', 1],
  wing_loading: ['kg_m2', 'lb_ft2', 0], rate_of_fire: ['rpm', 'rpm', 0], count: ['count', 'count', 0],
  torque: ['N_m', 'lb_ft', 0], fuel_consumption: ['L_100km', 'gal_us_100mi', 0], percent: ['pct', 'pct', 0], time: ['s', 's', 0],
};

/** The display units a new field that measures `q` starts with (parent design §7.3). */
export function defaultUnits(q: Quantity): Record<UnitSystem, string> {
  const [metric, imperial] = DEFAULT_UNITS[q];
  return { metric, imperial };
}

/** Decimals a new field that measures `q` shows. */
export function defaultPrecision(q: Quantity): number {
  return DEFAULT_UNITS[q][2];
}
