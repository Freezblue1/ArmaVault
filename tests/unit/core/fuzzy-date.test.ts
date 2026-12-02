import { describe, expect, it } from 'vitest';
import {
  compareFuzzy, formatFuzzy, fuzzyBounds, fuzzySortKey, isValidFuzzy, parseFuzzy,
} from '../../../src/core/domain/fuzzy-date';

describe('fuzzy dates', () => {
  it('builds sort keys with missing parts as zero', () => {
    expect(fuzzySortKey({ y: 1942 })).toBe(19420000);
    expect(fuzzySortKey({ y: 1942, m: 8, d: 6 })).toBe(19420806);
  });

  it('treats a year as the whole year and a month as the whole month', () => {
    expect(fuzzyBounds({ y: 1942 })).toEqual({ start: 19420101, end: 19421231 });
    expect(fuzzyBounds({ y: 1944, m: 2 }).end).toBe(19440229);
    expect(fuzzyBounds({ y: 1943, m: 2 }).end).toBe(19430228);
    expect(fuzzyBounds({ y: 1942, m: 8, d: 6 })).toEqual({ start: 19420806, end: 19420806 });
  });

  it('orders dates, with a bare year before its months', () => {
    expect(compareFuzzy({ y: 1942 }, { y: 1942, m: 1 })).toBeLessThan(0);
    expect(compareFuzzy({ y: 1943 }, { y: 1942, m: 12 })).toBeGreaterThan(0);
    expect(compareFuzzy({ y: 1942, m: 8 }, { y: 1942, m: 8 })).toBe(0);
  });

  it('parses the accepted input forms', () => {
    expect(parseFuzzy('1942')).toEqual({ y: 1942 });
    expect(parseFuzzy('1942-08')).toEqual({ y: 1942, m: 8 });
    expect(parseFuzzy(' 1942-08-06 ')).toEqual({ y: 1942, m: 8, d: 6 });
    expect(parseFuzzy('~1942')).toEqual({ y: 1942, approx: true });
    expect(parseFuzzy('c. 1942')).toEqual({ y: 1942, approx: true });
    expect(parseFuzzy('c1942-04')).toEqual({ y: 1942, m: 4, approx: true });
  });

  it('rejects invalid input', () => {
    expect(parseFuzzy('1942-02-30')).toBeNull();
    expect(parseFuzzy('1942-13')).toBeNull();
    expect(parseFuzzy('soon')).toBeNull();
    expect(parseFuzzy('')).toBeNull();
  });

  it('validates parts', () => {
    expect(isValidFuzzy({ y: 1944, m: 2, d: 29 })).toBe(true);
    expect(isValidFuzzy({ y: 1900, m: 2, d: 29 })).toBe(false);
    expect(isValidFuzzy({ y: 1942, d: 3 })).toBe(false);
    expect(isValidFuzzy({ y: 1942.5 })).toBe(false);
  });

  it('formats for display', () => {
    expect(formatFuzzy({ y: 1942 })).toBe('1942');
    expect(formatFuzzy({ y: 1942, m: 8 })).toBe('Aug 1942');
    expect(formatFuzzy({ y: 1942, m: 8, d: 6 })).toBe('6 Aug 1942');
    expect(formatFuzzy({ y: 1942, approx: true })).toBe('c. 1942');
  });
});
