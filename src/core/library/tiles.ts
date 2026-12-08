import type { CardTypeSummary } from '../domain/types';

/** Tile figures built-in types ship with (Phase 2 design §8); `$keyArmor` and `$dates` are special values. */
export const DEFAULT_TILE_FIELDS: Record<string, string[]> = {
  tank: ['main_guns.gun>caliber', '$keyArmor', 'combat_weight'],
  aircraft: ['max_speed', 'guns.gun>caliber', 'ceiling'],
  gun: ['caliber'],
  engine: ['power', 'thrust_dry'],
  conflict: ['$dates'],
};

/** Most figures a tile shows. */
export const MAX_TILE_FIELDS = 3;

/** Short labels and fixed precision the built-in figures have always used. */
export const TILE_LABELS: Record<string, string> = {
  'main_guns.gun>caliber': 'Main gun', $keyArmor: 'Front armor', combat_weight: 'Weight', max_speed: 'Max speed',
  'guns.gun>caliber': 'Largest gun', ceiling: 'Ceiling', caliber: 'Caliber', power: 'Power', thrust_dry: 'Thrust', $dates: 'Dates',
};
export const TILE_PRECISION: Record<string, number> = { $keyArmor: 0, max_speed: 0, ceiling: 0, power: 0 };

/** The figures a type's tiles show: the owner's pick, else the built-in default. */
export function tilePaths(type: CardTypeSummary): string[] {
  return (type.tileFields ?? DEFAULT_TILE_FIELDS[type.key] ?? []).slice(0, MAX_TILE_FIELDS);
}
