import type { Migration } from '../migrate';

/** Saved graph layouts and the cards placed on them (Phase 4 design §5). */
export const m004Graph: Migration = {
  version: 4,
  name: 'graph',
  up: (db) =>
    db.exec(`
CREATE TABLE graph_layout (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  show TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE graph_layout_node (
  id TEXT PRIMARY KEY,
  layout_id TEXT NOT NULL REFERENCES graph_layout(id),
  card_id TEXT NOT NULL REFERENCES card(id),
  x REAL NOT NULL,
  y REAL NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  UNIQUE (layout_id, card_id)
);
CREATE INDEX graph_layout_node_card ON graph_layout_node(card_id);
`),
};
