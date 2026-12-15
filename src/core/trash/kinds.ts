/** What the Trash holds (Round D design §6). Side-effect rows (memberships, tag links, index rows) are never listed. */
export type TrashKind =
  | 'card' | 'picture' | 'source' | 'collection' | 'smart' | 'tag'
  | 'comparison' | 'layout' | 'relation' | 'relationType' | 'choiceList';

export type TrashGroup = 'all' | 'cards' | 'pictures' | 'sources' | 'other';

export type TrashItem = {
  kind: TrashKind;
  id: string;
  label: string;
  /** Picture → its card's name; relation type → "and 14 relations". */
  detail: string;
  deletedAt: string;
  typeKey?: string;
  mediaUrl?: string;
};

export type TrashFilter = { group?: TrashGroup; q?: string };
export type TrashRef = { kind: TrashKind; id: string };

export function groupOf(kind: TrashKind): Exclude<TrashGroup, 'all'> {
  if (kind === 'card') return 'cards';
  if (kind === 'picture') return 'pictures';
  if (kind === 'source') return 'sources';
  return 'other';
}

/**
 * One SELECT per kind, all with the same columns: id, label, detail, deleted_at, type_key, sha256, ext, has_alpha, width, height.
 * Sample rows are left out: "Delete sample data" isn't something to restore one by one.
 */
const NO_MEDIA_COLS = 'NULL AS sha256, NULL AS ext, NULL AS has_alpha, NULL AS width, NULL AS height';

export const KIND_SELECTS: Record<TrashKind, string> = {
  card: `SELECT c.id, c.name AS label, '' AS detail, c.deleted_at, t.key AS type_key, ${NO_MEDIA_COLS}
           FROM card c JOIN card_type t ON t.id = c.card_type_id
          WHERE c.deleted_at IS NOT NULL AND c.is_sample = 0`,
  picture: `SELECT cm.id, COALESCE(NULLIF(cm.caption, ''), 'Picture') AS label, c.name AS detail, cm.deleted_at, NULL AS type_key,
                   m.sha256, m.ext, m.has_alpha, m.width, m.height
              FROM card_media cm JOIN card c ON c.id = cm.card_id JOIN media m ON m.id = cm.media_id
             WHERE cm.deleted_at IS NOT NULL AND cm.is_sample = 0`,
  source: `SELECT id, title AS label, COALESCE(author, '') AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
             FROM source WHERE deleted_at IS NOT NULL AND is_sample = 0`,
  collection: `SELECT id, name AS label, '' AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
                 FROM collection WHERE deleted_at IS NOT NULL AND is_sample = 0`,
  smart: `SELECT id, name AS label, '' AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
            FROM smart_collection WHERE deleted_at IS NOT NULL AND is_sample = 0`,
  tag: `SELECT id, name AS label, '' AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
          FROM tag WHERE deleted_at IS NOT NULL AND is_sample = 0`,
  comparison: `SELECT id, name AS label, '' AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
                 FROM comparison WHERE deleted_at IS NOT NULL`,
  layout: `SELECT id, name AS label, '' AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
             FROM graph_layout WHERE deleted_at IS NOT NULL AND is_sample = 0`,
  // A relation deleted together with its type is restored with the type, so it isn't listed on its own.
  relation: `SELECT r.id, f.name || ' → ' || LOWER(rt.label) || ' → ' || t.name AS label, '' AS detail, r.deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
               FROM relation r JOIN relation_type rt ON rt.id = r.relation_type_id
               JOIN card f ON f.id = r.from_card_id JOIN card t ON t.id = r.to_card_id
              WHERE r.deleted_at IS NOT NULL AND r.is_sample = 0
                AND (rt.deleted_at IS NULL OR rt.deleted_at <> r.deleted_at)`,
  relationType: `SELECT rt.id, rt.label, (SELECT CASE COUNT(*) WHEN 0 THEN '' WHEN 1 THEN 'and 1 relation' ELSE 'and ' || COUNT(*) || ' relations' END
                                            FROM relation r WHERE r.relation_type_id = rt.id AND r.deleted_at = rt.deleted_at) AS detail,
                        rt.deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
                   FROM relation_type rt WHERE rt.deleted_at IS NOT NULL AND rt.is_sample = 0 AND rt.is_builtin = 0`,
  choiceList: `SELECT id, name AS label, '' AS detail, deleted_at, NULL AS type_key, ${NO_MEDIA_COLS}
                 FROM choice_list WHERE deleted_at IS NOT NULL AND is_builtin = 0`,
};

export const TRASH_KINDS = Object.keys(KIND_SELECTS) as TrashKind[];
