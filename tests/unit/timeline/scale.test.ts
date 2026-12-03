import { describe, expect, it } from 'vitest';
import { ZOOM_STEPS, fuzzyToYearFraction, ticksFor, yearToX } from '../../../src/core/timeline/scale';

describe('timeline scale', () => {
  it('zooms from 4 to at most 120 px per year in ×1.5 steps', () => {
    expect(ZOOM_STEPS[0]).toBe(4);
    expect(ZOOM_STEPS.at(-1)!).toBeLessThanOrEqual(120);
    expect(ZOOM_STEPS.at(-1)! * 1.5).toBeGreaterThan(120);
    expect(ZOOM_STEPS).toEqual([4, 6, 9, 13.5, 20.3, 30.4, 45.6, 68.3, 102.5]);
  });

  it('spaces axis ticks by zoom', () => {
    expect(ticksFor(4, 1938, 1972)).toEqual([1940, 1950, 1960, 1970]);
    expect(ticksFor(20, 1938, 1956)).toEqual([1940, 1945, 1950, 1955]);
    expect(ticksFor(45, 1941.5, 1945)).toEqual([1942, 1943, 1944, 1945]);
  });

  it('converts years to pixels', () => {
    expect(yearToX(1950, 1940, 10)).toBe(100);
    expect(yearToX(1940.5, 1940, 4)).toBe(2);
  });

  it('turns fuzzy dates into fractional years at either edge', () => {
    expect(fuzzyToYearFraction({ y: 1942, m: 8 }, 'start')).toBeCloseTo(1942.58, 2);
    expect(fuzzyToYearFraction({ y: 1945 }, 'end')).toBe(1946);
    expect(fuzzyToYearFraction({ y: 1945 }, 'start')).toBe(1945);
    expect(fuzzyToYearFraction({ y: 1944, m: 12, d: 31 }, 'end')).toBe(1945);
    expect(fuzzyToYearFraction({ y: 1943, m: 7, d: 5 }, 'start')).toBeGreaterThan(1943.5);
  });
});
