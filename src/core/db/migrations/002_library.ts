import type { Migration } from '../migrate';

const STD = `
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0`;

/** Search index, full-text index, tags, collections and smart collections (Phase 2 design §5). */
export const m002Library: Migration = {
  version: 2,
  name: 'library',
  up: (db) =>
    db.exec(`
CREATE TABLE card_index (
  card_id TEXT NOT NULL REFERENCES card(id),
  path TEXT NOT NULL,
  row_key TEXT,
  num REAL,
  key TEXT,
  d_start INTEGER,
  d_end INTEGER
);
CREATE INDEX card_index_path_num ON card_index(path, num);
CREATE INDEX card_index_path_key ON card_index(path, key);
CREATE INDEX card_index_path_date ON card_index(path, d_start);
CREATE INDEX card_index_card_path ON card_index(card_id, path);

CREATE VIRTUAL TABLE card_fts USING fts5(
  card_id UNINDEXED, name, designations, body,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE tag (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_fold TEXT NOT NULL,
  color TEXT NOT NULL,${STD}
);
CREATE INDEX tag_name_fold ON tag(name_fold);

CREATE TABLE card_tag (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES card(id),
  tag_id TEXT NOT NULL REFERENCES tag(id),${STD},
  UNIQUE (card_id, tag_id)
);
CREATE INDEX card_tag_tag ON card_tag(tag_id);

CREATE TABLE collection (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,${STD}
);

CREATE TABLE collection_card (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collection(id),
  card_id TEXT NOT NULL REFERENCES card(id),
  sort_order INTEGER NOT NULL DEFAULT 0,${STD},
  UNIQUE (collection_id, card_id)
);
CREATE INDEX collection_card_card ON collection_card(card_id);

CREATE TABLE smart_collection (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,${STD}
);
`),
};
