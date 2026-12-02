import type { Condition } from '../../../core/search/query-types';

/** The filters offered in the panel (Phase 2 design §6.1), plus free text and any-field conditions. */
export type FilterId =
  | 'type' | 'nation' | 'operator' | 'family' | 'role' | 'era' | 'inService' | 'caliber' | 'gunType' | 'gun'
  | 'armor' | 'speed' | 'conflict' | 'tags' | 'collections' | 'text' | 'custom';

export const FILTER_MENU: { id: FilterId; label: string }[] = [
  { id: 'type', label: 'Card type' },
  { id: 'nation', label: 'Nation' },
  { id: 'operator', label: 'Operator' },
  { id: 'family', label: 'Family' },
  { id: 'role', label: 'Role' },
  { id: 'era', label: 'Era / generation' },
  { id: 'inService', label: 'In service during' },
  { id: 'caliber', label: 'Main gun caliber' },
  { id: 'gunType', label: 'Gun type' },
  { id: 'gun', label: 'Specific gun' },
  { id: 'armor', label: 'Armor' },
  { id: 'speed', label: 'Top speed' },
  { id: 'conflict', label: 'Conflict / outcome' },
  { id: 'tags', label: 'Tags' },
  { id: 'collections', label: 'Collections' },
  { id: 'text', label: 'Words' },
  { id: 'custom', label: 'Add condition on any field…' },
];

export const PATHS = {
  nation: ['nations'],
  operator: ['operators.nation'],
  family: ['family'],
  role: ['role'],
  era: ['eras'],
  caliber: ['main_guns.gun>caliber', 'guns.gun>caliber'],
  gunType: ['main_guns.gun>gun_type', 'guns.gun>gun_type'],
  gun: ['main_guns.gun', 'secondary_weapons.gun', 'guns.gun', 'defensive_guns.gun'],
  speed: ['speed_road', 'max_speed'],
} as const;

export const LISTS: Partial<Record<FilterId, string>> = {
  nation: 'nations', operator: 'nations', family: 'families', era: 'eras', gunType: 'gun_types',
};

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Which panel filter edits this condition. */
export function filterIdOf(c: Condition): FilterId {
  switch (c.kind) {
    case 'type': return 'type';
    case 'inService': return 'inService';
    case 'tag': return 'tags';
    case 'collection': return 'collections';
    case 'text': return 'text';
    case 'row': return c.rows === 'armor' ? 'armor' : c.rows === 'engagements' ? 'conflict' : 'custom';
    case 'choice':
      for (const id of ['nation', 'operator', 'family', 'role', 'era', 'gunType'] as const) if (same(c.paths, PATHS[id])) return id;
      return 'custom';
    case 'number':
      if (same(c.paths, PATHS.caliber)) return 'caliber';
      if (same(c.paths, PATHS.speed)) return 'speed';
      return 'custom';
    case 'ref': return same(c.paths, PATHS.gun) ? 'gun' : 'custom';
    default: return 'custom';
  }
}
