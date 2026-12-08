import type { Migration } from '../migrate';

/** Saved comparisons (Phase 6 Round A design §6.4). Settings reuse the `setting` table from 001. */
export const m006ComparisonSettings: Migration = {
  version: 6,
  name: 'comparison_settings',
  up: (db) =>
    db.exec(`
CREATE TABLE comparison (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  card_ids TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

`),
};
