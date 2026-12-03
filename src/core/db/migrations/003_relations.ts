import type { Migration } from '../migrate';

/** Relation types (data) and relations between cards (Phase 3 design §5). */
export const m003Relations: Migration = {
  version: 3,
  name: 'relations',
  up: (db) =>
    db.exec(`
CREATE TABLE relation_type (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  inverse_label TEXT,
  symmetric INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL CHECK (category IN ('lineage', 'rival', 'shared', 'together', 'custom')),
  lineage TEXT CHECK (lineage IN ('from_is_child', 'from_is_parent') OR lineage IS NULL),
  is_builtin INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE relation (
  id TEXT PRIMARY KEY,
  relation_type_id TEXT NOT NULL REFERENCES relation_type(id),
  from_card_id TEXT NOT NULL REFERENCES card(id),
  to_card_id TEXT NOT NULL REFERENCES card(id),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX relation_from ON relation(from_card_id);
CREATE INDEX relation_to ON relation(to_card_id);
CREATE INDEX relation_type_idx ON relation(relation_type_id);
`),
};
