import type { BuiltinChoiceList, BuiltinGroup, BuiltinType } from './dsl';
import { BUILTIN_CHOICE_LISTS } from './choice-lists';
import { SHARED_GROUPS } from './groups';
import { AIRCRAFT, AIRCRAFT_GROUPS } from './types/aircraft';
import { CONFLICT, CONFLICT_GROUPS, ENGINE, ENGINE_GROUPS, GUN, GUN_GROUPS } from './types/reference-types';
import { TANK, TANK_GROUPS } from './types/tank';

export { BUILTIN_CHOICE_LISTS };
export type { BuiltinChoiceList, BuiltinGroup, BuiltinType } from './dsl';

export const BUILTIN_GROUPS: BuiltinGroup[] = [
  ...SHARED_GROUPS, ...TANK_GROUPS, ...AIRCRAFT_GROUPS, ...GUN_GROUPS, ...ENGINE_GROUPS, ...CONFLICT_GROUPS,
];

/** In display order: vehicles first, then reference types. */
export const BUILTIN_TYPES: BuiltinType[] = [TANK, AIRCRAFT, GUN, ENGINE, CONFLICT];

/** A full set of built-in definitions, as `installBuiltins` installs them. */
export type BuiltinDefs = { lists: BuiltinChoiceList[]; groups: BuiltinGroup[]; types: BuiltinType[] };

export const CURRENT_DEFS: BuiltinDefs = { lists: BUILTIN_CHOICE_LISTS, groups: BUILTIN_GROUPS, types: BUILTIN_TYPES };
