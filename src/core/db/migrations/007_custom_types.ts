import type { Migration } from '../migrate';

/** Copied sections remember their original; types store their tile figures (Phase 6 Round B design §10). */
export const m007CustomTypes: Migration = {
  version: 7,
  name: 'custom_types',
  up: (db) =>
    db.exec(`
ALTER TABLE field_group ADD COLUMN copied_from TEXT;
ALTER TABLE card_type ADD COLUMN tile_fields TEXT;
`),
};
