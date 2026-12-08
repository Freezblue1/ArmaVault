import { choice, computed, multiChoice, num, ref, rows, text, type BuiltinGroup, type BuiltinType } from '../dsl';

export const AIRCRAFT_GROUPS: BuiltinGroup[] = [
  {
    key: 'aircraft_offense',
    label: 'Offensive armament',
    fields: [
      rows('guns', 'Guns and cannons', [
        ref('gun', 'Gun', ['gun']),
        num('count', 'Count', 'count'),
        text('location', 'Location'),
        num('rounds', 'Rounds per gun', 'count'),
      ]),
      rows('ordnance', 'Bombs, rockets and missiles', [
        choice('category', 'Category', 'ordnance_categories'),
        text('name', 'Name'),
        num('mass_each', 'Mass (each)', 'kg'),
        num('count', 'Count', 'count'),
        text('notes', 'Notes'),
      ]),
      num('max_payload', 'Max payload', 'kg', { better: 'higher' }),
      num('hardpoints', 'Hardpoints', 'count', { better: 'higher' }),
    ],
  },
  {
    key: 'aircraft_defense',
    label: 'Defensive capabilities',
    fields: [
      rows('defensive_guns', 'Defensive guns', [
        ref('gun', 'Gun', ['gun']),
        num('count', 'Count', 'count'),
        text('position', 'Position'),
        num('rounds', 'Rounds', 'count'),
      ]),
      text('armor_notes', 'Armor'),
      num('armor_mass', 'Armor mass', 'kg'),
      choice('self_sealing', 'Self-sealing tanks', 'self_sealing'),
      multiChoice('countermeasures', 'Countermeasures', 'countermeasures'),
      text('ecm', 'ECM'),
      text('stealth', 'Stealth features'),
    ],
  },
  {
    key: 'aircraft_performance',
    label: 'Performance',
    fields: [
      rows('engines', 'Engines', [
        ref('engine', 'Engine', ['engine']),
        num('count', 'Count', 'count'),
        num('power_each', 'Power (each)', 'hp_metric'),
        num('thrust_dry_each', 'Thrust dry (each)', 'kN'),
        num('thrust_ab_each', 'Thrust afterburner (each)', 'kN'),
      ]),
      num('max_speed', 'Max speed', 'km_h', { better: 'higher' }),
      num('max_speed_alt', 'Altitude of max speed', 'm'),
      num('ceiling', 'Service ceiling', 'm', { better: 'higher' }),
      num('range', 'Range', 'km', { better: 'higher' }),
      num('ferry_range', 'Ferry range', 'km', { better: 'higher' }),
      num('combat_radius', 'Combat radius', 'km', { better: 'higher' }),
      num('climb_rate', 'Climb rate', 'm_s', { quantity: 'climb_rate', better: 'higher' }),
      computed('wing_loading', 'Wing loading', 'wingLoading', { mass: 'loaded_weight', wingArea: 'wing_area' }, 'kg_m2', 1,
        { help: 'Loaded weight ÷ wing area', better: 'lower' }),
      computed('thrust_to_weight', 'Thrust-to-weight', 'thrustToWeight', { engines: 'engines', mass: 'loaded_weight' }, 'count', 2,
        { help: 'Total thrust (afterburner if known) ÷ loaded weight', better: 'higher' }),
      computed('power_to_weight', 'Power-to-weight', 'powerToWeight', { engines: 'engines', mass: 'loaded_weight' }, 'hp_t', 2,
        { help: 'Total engine power ÷ loaded weight', better: 'higher' }),
    ],
  },
  {
    key: 'aircraft_crew_dims_weights',
    label: 'Crew, dimensions and weights',
    fields: [
      num('crew', 'Crew', 'count'),
      num('length', 'Length', 'm'),
      num('wingspan', 'Wingspan', 'm'),
      num('height', 'Height', 'm'),
      num('wing_area', 'Wing area', 'm2'),
      num('empty_weight', 'Empty weight', 'kg'),
      num('loaded_weight', 'Loaded weight', 'kg'),
      num('mtow', 'Max takeoff weight', 'kg'),
    ],
  },
];

export const AIRCRAFT: BuiltinType = {
  key: 'aircraft',
  name: 'Aircraft',
  namePlural: 'Aircraft',
  icon: 'plane',
  category: 'vehicle',
  groups: ['identity', 'origin', 'service', 'history', 'track_record', 'assessment', 'aircraft_offense', 'aircraft_defense', 'aircraft_performance', 'aircraft_crew_dims_weights'],
};
