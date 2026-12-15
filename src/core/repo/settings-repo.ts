import type { SqlDriver } from '../db/driver';
import type { Clock } from '../ids';
import { sanitizeUnitPrefs, type UnitPrefs } from '../units/prefs';

export type ThemeChoice = 'light' | 'dark' | 'system';
const THEMES: readonly ThemeChoice[] = ['light', 'dark', 'system'];

/** Library-wide preferences in the `setting` key/value table, values stored as JSON. */
export class SettingsRepo {
  constructor(private readonly db: SqlDriver, private readonly clock: Clock) {}

  async unitPrefs(): Promise<UnitPrefs> {
    return sanitizeUnitPrefs(await this.read('units'));
  }

  async setUnitPrefs(prefs: UnitPrefs): Promise<void> {
    await this.write('units', sanitizeUnitPrefs(prefs));
  }

  async theme(): Promise<ThemeChoice> {
    const v = await this.read('theme');
    return THEMES.find((t) => t === v) ?? 'system';
  }

  async setTheme(theme: ThemeChoice): Promise<void> {
    if (!THEMES.includes(theme)) throw new Error(`Unknown theme: ${String(theme)}`);
    await this.write('theme', theme);
  }

  /** When the last backup (manual or automatic) finished, as an ISO time. */
  async lastBackup(): Promise<string | null> {
    const v = await this.read('backup.last');
    return typeof v === 'string' ? v : null;
  }

  async setLastBackup(iso: string): Promise<void> {
    await this.write('backup.last', iso);
  }

  private async read(key: string): Promise<unknown> {
    const [row] = await this.db.query<{ value: string }>('SELECT value FROM setting WHERE key = ?', [key]);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value) as unknown;
    } catch {
      return undefined;
    }
  }

  private async write(key: string, value: unknown): Promise<void> {
    const now = this.clock();
    await this.db.execute(
      `INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now],
    );
  }
}
