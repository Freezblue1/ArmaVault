import type { SqlDriver } from '../db/driver';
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
  ) {}

  countSamples(): Promise<number> {
    return countSamples(this.db);
  }

  loadSamples(): Promise<{ created: number; vehicles: number }> {
    return loadSamples(this.repos(), this.db);
  }

  deleteSamples(): Promise<{ deleted: number }> {
    return deleteSamples(this.db, this.types);
  }

  rebuildIndex(): Promise<{ cards: number }> {
    return rebuildAll(this.db, this.types);
  }
}
