import type { Migration } from '../migrate';

/** Standard columns every syncable record carries. */
const STD = `
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT`;

export const m001Init: Migration = {
  version: 1,
  name: 'init',
  up: (db) =>
    db.exec(`
CREATE TABLE card_type (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_plural TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('vehicle', 'reference')),
  is_builtin INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,${STD}
);

CREATE TABLE field_group (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_builtin INTEGER NOT NULL DEFAULT 0,${STD}
);

CREATE TABLE card_type_group (
  id TEXT PRIMARY KEY,
  card_type_id TEXT NOT NULL REFERENCES card_type(id),
  field_group_id TEXT NOT NULL REFERENCES field_group(id),
  sort_order INTEGER NOT NULL DEFAULT 0,${STD},
  UNIQUE (card_type_id, field_group_id)
);

CREATE TABLE field_def (
  id TEXT PRIMARY KEY,
  field_group_id TEXT NOT NULL REFERENCES field_group(id),
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  help TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,${STD},
  UNIQUE (field_group_id, key)
);

CREATE TABLE choice_list (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  allow_quick_add INTEGER NOT NULL DEFAULT 0,
  is_builtin INTEGER NOT NULL DEFAULT 0,${STD}
);

CREATE TABLE choice_item (
  id TEXT PRIMARY KEY,
  choice_list_id TEXT NOT NULL REFERENCES choice_list(id),
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  label_fold TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  color TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  is_builtin INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,${STD},
  UNIQUE (choice_list_id, key)
);

CREATE TABLE card (
  id TEXT PRIMARY KEY,
  card_type_id TEXT NOT NULL REFERENCES card_type(id),
  name TEXT NOT NULL,
  name_fold TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  cover_media_id TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,${STD}
);
CREATE INDEX card_type_idx ON card(card_type_id);
CREATE INDEX card_name_fold_idx ON card(name_fold);

CREATE TABLE card_ref (
  card_id TEXT NOT NULL REFERENCES card(id),
  field_path TEXT NOT NULL,
  target_card_id TEXT NOT NULL,
  PRIMARY KEY (card_id, field_path, target_card_id)
);
CREATE INDEX card_ref_target_idx ON card_ref(target_card_id);

CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`),
};
