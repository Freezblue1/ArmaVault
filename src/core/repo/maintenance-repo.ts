import type { SqlDriver } from '../db/driver';
import type { ExclusiveLock } from '../library/lock';
import { countSamples, deleteSamples, loadSamples } from '../sample/sample-loader';
import { rebuildAll } from '../search/index-store';
import type { CardTypeRepo } from './card-type-repo';
import type { Repositories } from './index';

/** Library-wide upkeep used by Settings: sample data and rebuilding the search index. */
export class MaintenanceRepo {
  constructor(
    private readonly db: SqlDriver,
    private readonly types: CardTypeRepo,
    private readonly repos: () => Repositories,
    private readonly lock: ExclusiveLock,
  ) {}

  countSamples(): Promise<number> {
    return countSamples(this.db);
  }

  loadSamples(): Promise<{ created: number; vehicles: number }> {
    return loadSamples(this.repos(), this.db);
  }

  /** What "Delete sample data" removes: the sample cards, and pictures the owner added to them. */
  async sampleImpact(): Promise<{ cards: number; ownPictures: number }> {
    const [row] = await this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM card_media m JOIN card c ON c.id = m.card_id AND c.is_sample = 1 WHERE m.is_sample = 0`,
    );
    return { cards: await countSamples(this.db), ownPictures: row?.n ?? 0 };
  }

  /**
   * Waits while a backup holds the maintenance lock: a backup lists its pictures after copying the
   * database, so picture rows removed in between would be missing from the zip.
   */
  deleteSamples(): Promise<{ deleted: number }> {
    return this.lock.run(() => deleteSamples(this.db, this.types));
  }

  rebuildIndex(): Promise<{ cards: number }> {
    return rebuildAll(this.db, this.types);
  }
}
