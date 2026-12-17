import { describe, expect, it } from 'vitest';
import { UNITS, fromSI, toSI } from '../../../src/core/units/units';
import { formatQuantity, parseNumberInput } from '../../../src/core/units/format';
import { DEFAULT_UNIT_PREFS, displayUnit, sanitizeUnitPrefs } from '../../../src/core/units/prefs';

describe('unit conversion', () => {
  it('converts power between metric hp and kW', () => {
    expect(fromSI(toSI(700, 'hp_metric'), 'kW')).toBeCloseTo(514.85, 2);
    expect(fromSI(toSI(1, 'hp_mech'), 'hp_metric')).toBeCloseTo(1.01387, 5);
  });

  it('converts lengths, pressures and speeds', () => {
    expect(fromSI(toSI(100, 'mm'), 'in')).toBeCloseTo(3.937, 3);
    expect(fromSI(toSI(1, 'kg_cm2'), 'psi')).toBeCloseTo(14.223, 3);
    expect(fromSI(toSI(45, 'km_h'), 'mph')).toBeCloseTo(27.96, 2);
    expect(fromSI(toSI(1, 'kn'), 'km_h')).toBeCloseTo(1.852, 6);
    expect(fromSI(toSI(17, 'm_s'), 'ft_min')).toBeCloseTo(3346.46, 2);
  });

  it('converts derived quantities', () => {
    expect(fromSI(toSI(12.28, 'hp_t'), 'W_kg')).toBeCloseTo(9.032, 3);
    expect(fromSI(toSI(196.1, 'kg_m2'), 'lb_ft2')).toBeCloseTo(40.16, 2);
  });

  it('round-trips every unit', () => {
    for (const key of Object.keys(UNITS)) {
      expect(fromSI(toSI(123.456, key), key)).toBeCloseTo(123.456, 9);
    }
  });

  it('throws on an unknown unit', () => {
    expect(() => toSI(1, 'furlong')).toThrow(/unknown unit/i);
  });
});

describe('formatQuantity', () => {
  it('formats with the unit label and precision', () => {
    expect(formatQuantity(57000, 't', 1)).toBe('57.0 t');
    expect(formatQuantity(0.10098, 'mm', 2)).toBe('100.98 mm');
    expect(formatQuantity(1347, 'count')).toBe('1,347');
    expect(formatQuantity(toSI(700, 'hp_metric'), 'hp_metric')).toBe('700 hp');
  });

  it('defaults to the fewest decimals that show the value', () => {
    expect(formatQuantity(6.316, 'm')).toBe('6.316 m');
    expect(formatQuantity(toSI(45, 'km_h'), 'km_h')).toBe('45 km/h');
  });
});

describe('parseNumberInput', () => {
  it('accepts thousands separators and decimals', () => {
    expect(parseNumberInput('1,347')).toEqual({ value: 1347, approx: false });
    expect(parseNumberInput('75.5')).toEqual({ value: 75.5, approx: false });
    expect(parseNumberInput(' 12 000 ')).toEqual({ value: 12000, approx: false });
  });

  it('reads a leading ~ or c. as approximate', () => {
    expect(parseNumberInput('~1300')).toEqual({ value: 1300, approx: true });
    expect(parseNumberInput('c. 12,000')).toEqual({ value: 12000, approx: true });
  });

  it('returns an error for anything else', () => {
    expect(parseNumberInput('abc')).toHaveProperty('error');
    expect(parseNumberInput('')).toHaveProperty('error');
    expect(parseNumberInput('1.2.3')).toHaveProperty('error');
  });
});

describe('displayUnit', () => {
  const armor = { quantity: 'length' as const, unit: { metric: 'mm', imperial: 'in' } };
  const power = { quantity: 'power' as const, unit: { metric: 'hp_metric', imperial: 'hp_mech' } };
  const ptw = { quantity: 'power_to_weight' as const, unit: { metric: 'hp_t', imperial: 'hp_short_ton' } };
  it('follows the system', () => {
    expect(displayUnit(armor, DEFAULT_UNIT_PREFS)).toBe('mm');
    expect(displayUnit(armor, { system: 'imperial', overrides: {} })).toBe('in');
  });
  it('applies a per-quantity override in either system', () => {
    expect(displayUnit(power, { system: 'imperial', overrides: { power: 'kW' } })).toBe('kW');
    expect(displayUnit(armor, { system: 'metric', overrides: { power: 'kW' } })).toBe('mm');
  });
  it('shows power-to-weight in kW/t when power is overridden to kW', () => {
    expect(displayUnit(ptw, { system: 'metric', overrides: { power: 'kW' } })).toBe('kW_t');
    expect(displayUnit(ptw, { system: 'imperial', overrides: { power: 'hp_metric' } })).toBe('hp_short_ton');
  });
});

describe('sanitizeUnitPrefs', () => {
  it('keeps valid values and drops the rest', () => {
    expect(sanitizeUnitPrefs({ system: 'imperial', overrides: { speed: 'kn', power: 'furlongs', mass: 't' } }))
      .toEqual({ system: 'imperial', overrides: { speed: 'kn' } });
    expect(sanitizeUnitPrefs('garbage')).toEqual(DEFAULT_UNIT_PREFS);
    expect(sanitizeUnitPrefs({ system: 'cubits' })).toEqual(DEFAULT_UNIT_PREFS);
  });
});

it('converts yards, feet per second and kW/t', () => {
  expect(toSI(500, 'yd')).toBeCloseTo(457.2);
  expect(fromSI(780, 'ft_s')).toBeCloseTo(2559.06, 2);
  expect(formatQuantity(20, 'kW_t')).toBe('20 kW/t');
});

describe('tank units', () => {
  it('converts torque, fuel consumption, percent and time', async () => {
    const { imperialOf, unitLabel } = await import('../../../src/core/units/units');
    const { defaultUnits } = await import('../../../src/core/units/prefs');
    expect(toSI(1, 'N_m')).toBe(1);
    expect(fromSI(toSI(100, 'lb_ft'), 'N_m')).toBeCloseTo(135.58, 2);
    expect(fromSI(toSI(50, 'L_100km'), 'gal_us_100mi')).toBeCloseTo(21.26, 2);
    expect(imperialOf('N_m')).toBe('lb_ft');
    expect(imperialOf('L_100km')).toBe('gal_us_100mi');
    expect(imperialOf('pct')).toBe('pct');
    expect(imperialOf('s')).toBe('s');
    expect(imperialOf('h')).toBe('h');
    expect(fromSI(toSI(2, 'h'), 's')).toBe(7200);
    expect(unitLabel('N_m')).toBe('N·m');
    expect(defaultUnits('torque')).toEqual({ metric: 'N_m', imperial: 'lb_ft' });
  });
});
