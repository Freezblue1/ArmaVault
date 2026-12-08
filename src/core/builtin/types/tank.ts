import { choice, computed, multiChoice, num, ref, rows, text, type BuiltinGroup, type BuiltinType } from '../dsl';

export const TANK_GROUPS: BuiltinGroup[] = [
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

export const TANK: BuiltinType = {
  key: 'tank',
  name: 'Tank',
  namePlural: 'Tanks',
  icon: 'tank',
  category: 'vehicle',
  groups: ['identity', 'origin', 'service', 'history', 'track_record', 'assessment', 'tank_offense', 'tank_defense', 'tank_mobility', 'tank_crew_dims'],
};
