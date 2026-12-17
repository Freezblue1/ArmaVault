import {
  choice, computed, date, multiChoice, multiText, num, ref, rich, roleChoice, rows, text, type BuiltinGroup, type BuiltinType,
} from '../dsl';

/** Guide text for a notes box: one bullet per line. */
const guide = (...lines: string[]) => lines.map((l) => `• ${l}`).join('\n');

/** Tank's own sections, in the owner's research order (Tank template design, 2026-12-17). */
export const TANK_SECTION_KEYS = [
  'tank_s01_identity', 'tank_s02_specs', 'tank_s03_mobility', 'tank_s04_armor', 'tank_s05_firepower', 'tank_s06_crew',
  'tank_s07_combat', 'tank_s08_variants', 'tank_s09_operators', 'tank_s10_upgrades', 'tank_s11_assessment', 'tank_s12_legacy',
] as const;

export const TANK_GROUPS: BuiltinGroup[] = [
  {
    key: 'tank_s01_identity',
    label: 'Identity and history',
    fields: [
      multiText('alt_names', 'Other designations, prototype and pilot names'),
      text('nickname', 'Nicknames'),
      roleChoice('role', 'Role'),
      multiChoice('nations', 'Nations of origin', 'nations'),
      choice('family', 'Family / lineage', 'families'),
      multiChoice('eras', 'Era', 'eras'),
      multiChoice('manufacturers', 'Manufacturers', 'manufacturers'),
      multiChoice('designers', 'Design team', 'designers'),
      date('design_start', 'Design start'),
      date('first_prototype', 'First prototype'),
      date('service_entry', 'Service entry'),
      date('retirement', 'Retirement'),
      choice('service_status', 'Service status', 'service_status'),
      date('production_start', 'Production start'),
      date('production_end', 'Production end'),
      num('number_built', 'Number built', 'count'),
      text('unit_cost', 'Unit cost', { placeholder: 'e.g. $46,000 (1944)' }),
      rows('production', 'Production by factory', [
        choice('factory', 'Factory', 'manufacturers'),
        date('from', 'From'),
        date('to', 'To'),
        num('built', 'Built', 'count'),
        text('notes', 'Notes'),
      ]),
      rich('history', 'Identity and history notes', {
        placeholder: guide(
          'Official designation, nicknames, prototype and pilot names (T24 → M24)',
          'Role and doctrine: light, medium, heavy, MBT, tank destroyer, recon, infantry support',
          'Origin: the requirement, competing designs, cancelled predecessors, design team and manufacturers',
          'Production: total built, years, factories, unit cost, production blocks and changes',
          'Replaced what, and replaced by what (link them with Successor of)',
        ),
      }),
    ],
  },
  {
    key: 'tank_s02_specs',
    label: 'Basic specs',
    fields: [
      num('crew', 'Crew', 'count'),
      multiText('crew_positions', 'Crew positions'),
      num('combat_weight', 'Combat weight', 't'),
      num('empty_weight', 'Empty weight', 't'),
      num('length_hull', 'Length (hull)', 'm'),
      num('length_gun', 'Length (with gun)', 'm'),
      num('width', 'Width', 'm'),
      num('height', 'Height', 'm'),
      num('ground_clearance', 'Ground clearance', 'm'),
      num('ground_pressure', 'Ground pressure', 'kg_cm2', { better: 'lower' }),
      rich('specs_notes', 'Basic specs notes', {
        placeholder: guide(
          'Crew size and positions',
          'Weight (combat and empty), length (with and without gun), width, height, ground clearance',
          'Ground pressure',
        ),
      }),
    ],
  },
  {
    key: 'tank_s03_mobility',
    label: 'Mobility',
    fields: [
      rows('engines', 'Engines', [
        ref('engine', 'Engine', ['engine']),
        num('count', 'Count', 'count'),
        num('power_each', 'Power, gross (each)', 'hp_metric'),
        num('power_net', 'Power, net (each)', 'hp_metric'),
        num('torque', 'Torque', 'N_m'),
      ]),
      text('transmission', 'Transmission'),
      num('gears_forward', 'Gears forward', 'count'),
      num('gears_reverse', 'Gears reverse', 'count'),
      choice('steering', 'Steering', 'steering_types'),
      computed('power_to_weight', 'Power-to-weight', 'powerToWeight', { engines: 'engines', mass: 'combat_weight' }, 'hp_t', 2,
        { help: 'Total engine power ÷ combat weight', better: 'higher' }),
      num('speed_road', 'Top speed (road)', 'km_h', { better: 'higher' }),
      num('speed_offroad', 'Top speed (off-road)', 'km_h', { better: 'higher' }),
      num('range_road', 'Range (road)', 'km', { better: 'higher' }),
      num('range_offroad', 'Range (off-road)', 'km', { better: 'higher' }),
      num('fuel_capacity', 'Fuel capacity', 'L'),
      num('fuel_consumption', 'Fuel consumption (road)', 'L_100km', { better: 'lower' }),
      choice('suspension', 'Suspension', 'suspension'),
      num('track_width', 'Track width', 'mm'),
      num('road_wheels', 'Road wheels per side', 'count'),
      num('gradient', 'Gradient', 'pct', { better: 'higher' }),
      num('side_slope', 'Side slope', 'pct', { better: 'higher' }),
      num('trench', 'Trench', 'm', { better: 'higher' }),
      num('vertical_step', 'Vertical step', 'm', { better: 'higher' }),
      num('fording', 'Fording', 'm', { better: 'higher' }),
      num('fording_snorkel', 'Fording with snorkel', 'm', { better: 'higher' }),
      num('turning_radius', 'Turning radius', 'm', { better: 'lower' }),
      choice('pivot_steer', 'Pivot steer', 'yes_no'),
      choice('amphibious', 'Amphibious', 'yes_no'),
      choice('air_transportable', 'Air-transportable', 'yes_no'),
      num('engine_change_time', 'Engine change time', 'h', { better: 'lower' }),
      rich('mobility_notes', 'Mobility notes', {
        placeholder: guide(
          'Engine: type, fuel, horsepower (net and gross), torque (fuel and engine type come from the linked Engine card)',
          'Transmission and steering: type, number of gears, how it turns',
          'Power-to-weight ratio',
          'Speed: road and off-road',
          'Range: road and off-road, fuel capacity, fuel consumption',
          'Suspension and tracks: type, track width, road wheels',
          'Obstacle crossing: gradient, side slope, trench, vertical step, fording depth (with and without a snorkel)',
          'Turning radius, whether it can pivot-steer, whether it can swim or be airlifted',
          'Reliability and maintenance: common failures, how easy it is to repair, engine-change time',
        ),
      }),
    ],
  },
  {
    key: 'tank_s04_armor',
    label: 'Armor',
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
      multiText('weak_points', 'Weak points'),
      text('active_protection', 'Active protection'),
      choice('nbc', 'NBC protection', 'nbc'),
      choice('fire_suppression', 'Fire suppression', 'fire_suppression'),
      rich('armor_notes', 'Armor notes', {
        placeholder: guide(
          'Thickness at each location: hull front, sides, rear, roof, floor, turret front, sides, rear',
          'Slope angle and effective line-of-sight thickness',
          'Material and construction: RHA, cast, welded or riveted, spaced, composite, ERA, appliqué',
          'Weak points: gun mantlet edges, driver’s hatch, turret ring, engine deck, ammo racks',
          'Protection against specific threats: small arms, autocannon, tank guns, ATGMs, RPGs, mines, artillery, air attack',
          'NBC protection and fire suppression',
        ),
      }),
    ],
  },
  {
    key: 'tank_s05_firepower',
    label: 'Firepower',
    fields: [
      rows('main_guns', 'Main guns', [
        ref('gun', 'Gun', ['gun']),
        choice('mount', 'Mount', 'tank_mounts'),
        num('rounds', 'Rounds stowed', 'count'),
      ], { compare: { follow: 'gun' } }),
      num('ammo_stowage', 'Ammunition carried', 'count', { better: 'higher' }),
      choice('loading', 'Loading', 'loading'),
      num('reload_time', 'Reload time', 's', { better: 'lower' }),
      num('practical_rof', 'Practical rate of fire', 'rpm', { better: 'higher' }),
      num('elevation', 'Elevation', 'deg', { better: 'higher' }),
      num('depression', 'Depression', 'deg', { better: 'higher' }),
      choice('traverse_drive', 'Turret drive', 'traverse_drives'),
      num('traverse_time', 'Full traverse time', 's', { help: 'Seconds for a full 360° turn', better: 'lower' }),
      choice('stabilization', 'Stabilization', 'stabilization'),
      text('fire_control', 'Fire control'),
      choice('rangefinder', 'Rangefinder', 'rangefinders'),
      multiChoice('night_vision', 'Night vision', 'night_vision'),
      rows('secondary_weapons', 'Secondary weapons', [
        ref('gun', 'Weapon', ['gun']),
        num('count', 'Count', 'count'),
        choice('mount', 'Mount', 'tank_mounts'),
        num('rounds', 'Rounds', 'count'),
      ]),
      text('smoke', 'Smoke dischargers'),
      rich('firepower_notes', 'Firepower notes', {
        placeholder: guide(
          'Main gun: caliber, barrel length (L/xx), smoothbore or rifled, manufacturer, muzzle velocity (kept on the Gun card)',
          'Ammunition: every type and the mix carried (the Gun card lists the rounds)',
          'Penetration tables: by round, range and impact angle, plus the test standard used (on the Gun card)',
          'Rate of fire and reload: manual or autoloader',
          'Elevation and depression, traverse speed, stabilization',
          'Fire control: sights, rangefinder, ballistic computer, thermal and night vision',
          'Secondary weapons: coaxial, hull, AA, smoke dischargers',
          'Accuracy, first-round hit probability, and real-world gun handling',
        ),
      }),
    ],
  },
  {
    key: 'tank_s06_crew',
    label: 'Crew and ergonomics',
    fields: [
      text('radio', 'Radio'),
      choice('ammo_storage', 'Ammunition storage', 'ammo_storage'),
      text('ammo_location', 'Where the ammunition sits'),
      rich('crew_notes', 'Crew and ergonomics notes', {
        placeholder: guide(
          'Interior space, hatch layout, visibility (periscopes, cupola)',
          'Radio equipment and communication',
          'Ammunition stowage: wet or dry, location, how likely it is to explode',
          'Escape routes, fatigue and heat, and crew opinions',
        ),
      }),
    ],
  },
  {
    key: 'tank_s07_combat',
    label: 'Combat record',
    fields: [
      rows('engagements', 'Engagements', [
        ref('conflict', 'Conflict / battle', ['conflict']),
        date('date_from', 'From'),
        date('date_to', 'To'),
        text('place', 'Place'),
        choice('outcome', 'Outcome', 'outcomes'),
        text('notes', 'Notes'),
      ]),
      rich('assessment', 'Combat record notes', {
        placeholder: guide(
          'Wars and battles in which it fought, and who it faced (link opponents with Faced in combat)',
          'Kill and loss figures (note which sources conflict)',
          'Famous actions, failures and tactical lessons',
          'Crew and commander assessments, period and modern historian verdicts',
        ),
      }),
    ],
  },
  {
    key: 'tank_s08_variants',
    label: 'Variants and derivatives',
    fields: [
      rows('variants', 'Variants', [
        text('name', 'Name'),
        choice('kind', 'Kind', 'variant_kinds'),
        num('built', 'Built', 'count'),
        text('notes', 'Notes'),
      ]),
      rich('variants_notes', 'Variants and derivatives notes', {
        placeholder: guide(
          'Prototypes, experimental versions and sub-models (A1, A2…)',
          'Specialized versions: recovery, bridge-layer, engineer, flamethrower, command, AA',
          'Chassis derivatives: SPGs, howitzers, AA guns, carriers',
          'Field modifications, kits and upgrade packages',
          'Variants with their own card: link them with Variant of, Derived from or Shares chassis with',
        ),
      }),
    ],
  },
  {
    key: 'tank_s09_operators',
    label: 'Operators and exports',
    fields: [
      rows('operators', 'Operators', [
        choice('nation', 'Nation', 'nations'),
        date('from', 'From'),
        date('to', 'To'),
        num('quantity', 'Quantity', 'count'),
        choice('acquired', 'Acquired', 'acquisition'),
        text('notes', 'Notes'),
      ]),
      rich('operators_notes', 'Operators and exports notes', {
        placeholder: guide(
          'Every user country, quantity, years of service and source of acquisition (purchase, aid, capture, surplus)',
          'Second-hand transfers and notable service histories',
          'Retirement dates and the replacement vehicle',
        ),
      }),
    ],
  },
  {
    key: 'tank_s10_upgrades',
    label: 'Modernizations and conversions',
    fields: [
      rows('upgrades', 'Modernizations', [
        text('name', 'Name'),
        text('by', 'By'),
        date('year', 'Year'),
        num('converted', 'Converted', 'count'),
        text('changes', 'Changes'),
      ]),
      rich('upgrades_notes', 'Modernizations and conversions notes', {
        placeholder: guide(
          'New engines, guns, fire control, armor kits, ERA and ATGMs',
          'Who did the work, how many were converted, and what changed in weight and performance',
          'Conversions to other roles, such as fixed bunkers or coastal guns',
        ),
      }),
    ],
  },
  {
    key: 'tank_s11_assessment',
    label: 'Comparison and assessment',
    fields: [
      multiText('strengths', 'Strengths'),
      multiText('weaknesses', 'Weaknesses'),
      num('rating', 'My rating (0–10)', 'count', { precision: 1, help: '0 to 10, half steps allowed', better: 'higher' }),
      rich('personal_notes', 'Comparison and assessment notes', {
        placeholder: guide(
          'Contemporary opponents and allied equivalents, plus predecessors and successors (link them with Faced in combat, Designed to counter or Successor of)',
          'Strengths and weaknesses',
          'Where it fit its doctrine and where it was misused',
        ),
      }),
    ],
  },
  {
    key: 'tank_s12_legacy',
    label: 'Legacy and preservation',
    fields: [
      rows('survivors', 'Surviving vehicles', [
        text('where', 'Where'),
        choice('nation', 'Nation', 'nations'),
        choice('running', 'Running', 'yes_no'),
        text('notes', 'Notes'),
      ]),
      rich('legacy_notes', 'Legacy and preservation notes', {
        placeholder: guide(
          'Surviving vehicles and museums, running examples',
          'Model kits, games and film appearances',
          'Influence on later designs',
        ),
      }),
    ],
  },
];

export const TANK: BuiltinType = {
  key: 'tank',
  name: 'Tank',
  namePlural: 'Tanks',
  icon: 'tank',
  category: 'vehicle',
  groups: [...TANK_SECTION_KEYS],
};
