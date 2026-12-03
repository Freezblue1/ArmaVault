import type { Migration } from '../migrate';

const STD = `
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0`;

/** Images, annotations, sources and the derived citation index (Phase 5 design §5). */
export const m005Media: Migration = {
  version: 5,
  name: 'media',
  up: (db) =>
    db.exec(`
CREATE TABLE source (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('book', 'website', 'video', 'document')),
  title TEXT NOT NULL,
  author TEXT,
  publisher TEXT,
  year INTEGER,
  url TEXT,
  notes TEXT,
  fold TEXT NOT NULL DEFAULT '',${STD}
);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  ext TEXT NOT NULL,
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  has_alpha INTEGER NOT NULL DEFAULT 0,${STD}
);

CREATE TABLE card_media (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES card(id),
  media_id TEXT NOT NULL REFERENCES media(id),
  caption TEXT,
  credit TEXT,
  source_id TEXT REFERENCES source(id),
  date TEXT,
  license TEXT,
  license_url TEXT,
  sort REAL NOT NULL,${STD}
);
CREATE INDEX card_media_card ON card_media(card_id, sort);
CREATE INDEX card_media_media ON card_media(media_id);
CREATE INDEX card_media_source ON card_media(source_id);

CREATE TABLE annotation (
  id TEXT PRIMARY KEY,
  card_media_id TEXT NOT NULL UNIQUE REFERENCES card_media(id),
  shapes TEXT NOT NULL,${STD}
);

CREATE TABLE citation_index (
  card_id TEXT NOT NULL REFERENCES card(id),
  path TEXT NOT NULL,
  row_key TEXT,
  source_id TEXT NOT NULL,
  location TEXT NOT NULL
);
CREATE INDEX citation_index_source ON citation_index(source_id);
CREATE INDEX citation_index_card ON citation_index(card_id);
`),
};
