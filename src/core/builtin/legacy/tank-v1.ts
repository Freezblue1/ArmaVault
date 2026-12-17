import { choice, computed, multiChoice, num, ref, rows, text, type BuiltinGroup, type BuiltinType } from '../dsl';
import { BUILTIN_CHOICE_LISTS, type BuiltinDefs } from '../index';
import { SHARED_GROUPS } from '../groups';
import { AIRCRAFT, AIRCRAFT_GROUPS } from '../types/aircraft';
import { CONFLICT, CONFLICT_GROUPS, ENGINE, ENGINE_GROUPS, GUN, GUN_GROUPS } from '../types/reference-types';

/**
 * The Tank type as it was up to 0.6.0: the six shared sections plus four of its own. Kept so the
 * upgrade can recognise an old library (labels the owner hasn't renamed, where fields used to sit)
 * and so tests can build one. Never installed into a new library.
 */

export const LEGACY_TANK_GROUPS: BuiltinGroup[] = [
  {
    key: 'tank_offense',
    label: 'Offensive armament',
    fields: [
      rows('main_guns', 'Main guns', [
        ref('gun', 'Gun', ['gun']),
        choice('mount', 'Mount', 'tank_mounts'),
        num('rounds', 'Rounds stowed', 'count'),
      ], { compare: { follow: 'gun' } }),
      rows('secondary_weapons', 'Secondary weapons', [
        ref('gun', 'Weapon', ['gun']),
        num('count', 'Count', 'count'),
        choice('mount', 'Mount', 'tank_mounts'),
        num('rounds', 'Rounds', 'count'),
      ]),
      num('ammo_stowage', 'Total ammunition stowage', 'count', { better: 'higher' }),
      text('fire_control', 'Fire control'),
      choice('stabilization', 'Stabilization', 'stabilization'),
    ],
  },
  {
    key: 'tank_defense',
    label: 'Defensive capabilities',
    fields: [
      rows('armor', 'Armor zones', [
        choice('zone', 'Zone', 'armor_zones'),
        num('thickness', 'Thickness', 'mm', { better: 'higher' }),
        num('angle', 'Angle', 'deg', { min: 0 }),
        choice('angle_ref', 'Angle from', 'angle_refs', { help: 'Default: from vertical' }),
        computed('effective', 'Effective', 'effectiveArmor', { thickness: 'thickness', angle: 'angle', angleRef: 'angle_ref' }, 'mm', 2,
          { help: 'Thickness ÷ cos(angle from vertical)', better: 'higher' }),
        num('rhae_ke', 'RHAe vs KE', 'mm', { help: 'Equivalent steel vs kinetic rounds (composite armor)', better: 'higher' }),
        num('rhae_ce', 'RHAe vs CE', 'mm', { help: 'Equivalent steel vs shaped charges (composite armor)', better: 'higher' }),
        text('notes', 'Notes'),
      ], { compare: { match: 'zone', value: 'effective', detail: ['thickness', 'angle'] } }),
      multiChoice('armor_types', 'Armor types', 'armor_types'),
      text('active_protection', 'Active protection'),
      text('smoke', 'Smoke'),
      choice('nbc', 'NBC protection', 'nbc'),
    ],
  },
  {
    key: 'tank_mobility',
    label: 'Mobility',
    fields: [
      rows('engines', 'Engines', [
        ref('engine', 'Engine', ['engine']),
        num('count', 'Count', 'count'),
        num('power_each', 'Power (each)', 'hp_metric'),
      ]),
      num('combat_weight', 'Combat weight', 't'),
      computed('power_to_weight', 'Power-to-weight', 'powerToWeight', { engines: 'engines', mass: 'combat_weight' }, 'hp_t', 2,
        { help: 'Total engine power ÷ combat weight', better: 'higher' }),
      num('speed_road', 'Top speed (road)', 'km_h', { better: 'higher' }),
      num('speed_offroad', 'Top speed (off-road)', 'km_h', { better: 'higher' }),
      num('range_road', 'Range (road)', 'km', { better: 'higher' }),
      num('range_offroad', 'Range (off-road)', 'km', { better: 'higher' }),
      choice('suspension', 'Suspension', 'suspension'),
      num('ground_pressure', 'Ground pressure', 'kg_cm2', { better: 'lower' }),
      text('transmission', 'Transmission'),
    ],
  },
  {
    key: 'tank_crew_dims',
    label: 'Crew and dimensions',
    fields: [
      num('crew', 'Crew', 'count'),
      num('length_hull', 'Length (hull)', 'm'),
      num('length_gun', 'Length (with gun)', 'm'),
      num('width', 'Width', 'm'),
      num('height', 'Height', 'm'),
    ],
  },
];

export const LEGACY_TANK: BuiltinType = {
  key: 'tank',
  name: 'Tank',
  namePlural: 'Tanks',
  icon: 'tank',
  category: 'vehicle',
  groups: ['identity', 'origin', 'service', 'history', 'track_record', 'assessment', 'tank_offense', 'tank_defense', 'tank_mobility', 'tank_crew_dims'],
};

/** Everything `installBuiltins` installed in 0.6.0. */
export const LEGACY_DEFS: BuiltinDefs = {
  lists: BUILTIN_CHOICE_LISTS,
  groups: [...SHARED_GROUPS, ...LEGACY_TANK_GROUPS, ...AIRCRAFT_GROUPS, ...GUN_GROUPS, ...ENGINE_GROUPS, ...CONFLICT_GROUPS],
  types: [LEGACY_TANK, AIRCRAFT, GUN, ENGINE, CONFLICT],
};
