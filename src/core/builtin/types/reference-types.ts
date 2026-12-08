import { choice, date, multiChoice, num, ref, rows, text, type BuiltinGroup, type BuiltinType } from '../dsl';

export const GUN_GROUPS: BuiltinGroup[] = [
  {
    key: 'gun_ballistics',
    label: 'Ballistics',
    fields: [
      num('caliber', 'Caliber', 'mm'),
      num('barrel_calibers', 'Barrel length (calibers)', 'count'),
      num('barrel_length', 'Barrel length', 'm'),
      choice('gun_type', 'Gun type', 'gun_types'),
      num('rate_of_fire', 'Rate of fire', 'rpm'),
      rows('ammunition', 'Ammunition', [
        text('name', 'Name'),
        choice('ammo_type', 'Type', 'ammo_types'),
        num('projectile_mass', 'Projectile mass', 'kg'),
        num('muzzle_velocity', 'Muzzle velocity', 'm_s', { quantity: 'velocity', imperial: 'ft_s' }),
        rows('penetration', 'Penetration', [
          num('distance', 'Distance', 'm', { imperial: 'yd' }),
          num('plate_angle', 'Plate angle', 'deg'),
          num('penetration', 'Penetration', 'mm'),
          text('notes', 'Notes'),
        ]),
        text('notes', 'Notes'),
      ]),
    ],
  },
];

export const ENGINE_GROUPS: BuiltinGroup[] = [
  {
    key: 'engine_specs',
    label: 'Specifications',
    fields: [
      choice('engine_type', 'Engine type', 'engine_types'),
      text('configuration', 'Configuration', { placeholder: 'e.g. V12' }),
      num('displacement', 'Displacement', 'L'),
      num('power', 'Power', 'hp_metric'),
      num('thrust_dry', 'Thrust (dry)', 'kN'),
      num('thrust_ab', 'Thrust (afterburner)', 'kN'),
      num('dry_weight', 'Dry weight', 'kg'),
      choice('cooling', 'Cooling', 'cooling'),
    ],
  },
];

export const CONFLICT_GROUPS: BuiltinGroup[] = [
  {
    key: 'conflict_details',
    label: 'Conflict',
    fields: [
      choice('kind', 'Kind', 'conflict_kinds'),
      ref('part_of', 'Part of', ['conflict']),
      date('start', 'Start'),
      date('end', 'End'),
      text('place', 'Place / theater'),
      rows('belligerents', 'Belligerents', [
        text('side', 'Side'),
        multiChoice('nations', 'Nations', 'nations'),
      ]),
      text('outcome_summary', 'Outcome'),
      choice('timeline_band', 'Show as timeline band', 'yes_no'),
    ],
  },
];

export const GUN: BuiltinType = {
  key: 'gun', name: 'Gun', namePlural: 'Guns', icon: 'gun', category: 'reference',
  groups: ['identity', 'origin', 'service', 'history', 'assessment', 'gun_ballistics'],
};

export const ENGINE: BuiltinType = {
  key: 'engine', name: 'Engine', namePlural: 'Engines', icon: 'engine', category: 'reference',
  groups: ['identity', 'origin', 'service', 'history', 'assessment', 'engine_specs'],
};

export const CONFLICT: BuiltinType = {
  key: 'conflict', name: 'Conflict', namePlural: 'Conflicts', icon: 'conflict', category: 'reference',
  groups: ['identity', 'history', 'assessment', 'conflict_details'],
};
