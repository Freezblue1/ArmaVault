import { describe, expect, it } from 'vitest';

describe('toolchain', () => {
  it('runs tests', () => {
    expect(1 + 1).toBe(2);
  });

  it('has node:sqlite available', async () => {
    const sqlite = await import('node:sqlite');
    expect(typeof sqlite.DatabaseSync).toBe('function');
  });
});

describe('joinPath', () => {
  it('joins with single separators', async () => {
    const { joinPath } = await import('../../src/core/fs');
    expect(joinPath('C:\\lib\\', '/snapshots/', 'a.db')).toBe('C:\\lib/snapshots/a.db');
    expect(joinPath('/tmp/x', 'media')).toBe('/tmp/x/media');
  });
});
