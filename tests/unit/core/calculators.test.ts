import { describe, expect, it } from 'vitest';
import {
  CALCULATORS, effectiveArmor, powerToWeight, thrustToWeight, wingLoading,
} from '../../../src/core/calc/calculators';
import { fromSI, toSI } from '../../../src/core/units/units';
import type { CardData, Row } from '../../../src/core/domain/types';

describe('effectiveArmor', () => {
  it('divides by the cosine of the angle from vertical', () => {
    expect(effectiveArmor(0.1, 8, 'vertical')! * 1000).toBeCloseTo(100.98, 2); // Tiger I upper hull
  });

  it('converts an angle measured from horizontal', () => {
    expect(effectiveArmor(0.08, 35, 'horizontal')! * 1000).toBeCloseTo(139.48, 2); // 55° from vertical
  });

  it('returns null at or beyond 90° and for negative inputs', () => {
    expect(effectiveArmor(0.08, 90, 'vertical')).toBeNull();
    expect(effectiveArmor(0.08, -5, 'vertical')).toBeNull();
    expect(effectiveArmor(-0.08, 10, 'vertical')).toBeNull();
  });
});

describe('ratio calculators', () => {
  it('computes power-to-weight in W/kg', () => {
    expect(fromSI(powerToWeight(toSI(700, 'hp_metric'), 57000)!, 'hp_t')).toBeCloseTo(12.28, 2);
  });

  it('computes wing loading in kg/m²', () => {
    expect(wingLoading(3148, 16.05)).toBeCloseTo(196.14, 2); // Bf 109 G-6
  });

  it('computes thrust-to-weight with standard gravity', () => {
    expect(thrustToWeight(2 * 105_700, 20_200)).toBeCloseTo(1.067, 3);
  });

  it('returns null for zero or missing denominators', () => {
    expect(powerToWeight(500_000, 0)).toBeNull();
    expect(wingLoading(3000, 0)).toBeNull();
    expect(thrustToWeight(0, 1000)).toBeNull();
  });
});

const row = (cells: Record<string, number | string>, id = 'r'): Row => {
  const r: Row = { _id: id };
  for (const [k, v] of Object.entries(cells)) r[k] = { v };
  return r;
};

describe('CALCULATORS registry', () => {
  it('reads armor inputs from the row, defaulting the reference to vertical', () => {
    const calc = CALCULATORS.effectiveArmor;
    const inputs = { thickness: 'thickness', angle: 'angle', angleRef: 'angle_ref' };
    expect(calc({ data: {}, row: row({ thickness: 0.1, angle: 8 }) }, inputs)! * 1000).toBeCloseTo(100.98, 2);
    expect(calc({ data: {}, row: row({ thickness: 0.08, angle: 35, angle_ref: 'horizontal' }) }, inputs)! * 1000)
      .toBeCloseTo(139.48, 2);
    expect(calc({ data: {}, row: row({ angle: 8 }) }, inputs)).toBeNull();
  });

  it('sums engine rows for power-to-weight', () => {
    const data: CardData = {
      engines: { v: [row({ power_each: 300_000, count: 2 }, 'a')] },
      combat_weight: { v: 30_000 },
    };
    expect(CALCULATORS.powerToWeight({ data }, { engines: 'engines', mass: 'combat_weight' })).toBeCloseTo(20, 6);
  });

  it('treats a missing engine count as one', () => {
    const data: CardData = { engines: { v: [row({ power_each: 300_000 }, 'a')] }, combat_weight: { v: 30_000 } };
    expect(CALCULATORS.powerToWeight({ data }, { engines: 'engines', mass: 'combat_weight' })).toBeCloseTo(10, 6);
  });

  it('uses afterburning thrust when present for thrust-to-weight', () => {
    const data: CardData = {
      engines: { v: [row({ thrust_dry_each: 65_000, thrust_ab_each: 105_700, count: 2 }, 'a')] },
      loaded_weight: { v: 20_200 },
    };
    expect(CALCULATORS.thrustToWeight({ data }, { engines: 'engines', mass: 'loaded_weight' })).toBeCloseTo(1.067, 3);
  });

  it('returns null thrust-to-weight for propeller-only engines', () => {
    const data: CardData = { engines: { v: [row({ power_each: 1_084_000 }, 'a')] }, loaded_weight: { v: 3148 } };
    expect(CALCULATORS.thrustToWeight({ data }, { engines: 'engines', mass: 'loaded_weight' })).toBeNull();
  });

  it('reads wing loading inputs from top-level fields', () => {
    const data: CardData = { loaded_weight: { v: 3148 }, wing_area: { v: 16.05 } };
    expect(CALCULATORS.wingLoading({ data }, { mass: 'loaded_weight', wingArea: 'wing_area' })).toBeCloseTo(196.14, 2);
  });
});
