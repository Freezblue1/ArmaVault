import { items, type BuiltinChoiceList } from './dsl';

const list = (key: string, name: string, labels: Parameters<typeof items>[0], allowQuickAdd = false): BuiltinChoiceList => ({
  key, name, allowQuickAdd, items: items(labels),
});

export const BUILTIN_CHOICE_LISTS: BuiltinChoiceList[] = [
  list('nations', 'Nations', [
    ['de', 'Germany'], ['de_1933', 'Germany (1933–45)'], ['de_west', 'West Germany'], ['de_east', 'East Germany'],
    ['su', 'Soviet Union'], ['ru', 'Russia'], ['ru_empire', 'Russian Empire'], ['us', 'United States'],
    ['gb', 'United Kingdom'], ['fr', 'France'], ['it', 'Italy'], ['jp', 'Japan'], ['cn', 'China'],
    ['tw', 'Taiwan'], ['il', 'Israel'], ['se', 'Sweden'], ['cs', 'Czechoslovakia'], ['cz', 'Czech Republic'],
    ['pl', 'Poland'], ['hu', 'Hungary'], ['fi', 'Finland'], ['ca', 'Canada'], ['au', 'Australia'],
    ['in', 'India'], ['kr', 'South Korea'], ['kp', 'North Korea'], ['ua', 'Ukraine'], ['ro', 'Romania'],
    ['nl', 'Netherlands'], ['be', 'Belgium'], ['es', 'Spain'], ['ch', 'Switzerland'], ['at', 'Austria'],
    ['at_hu', 'Austria-Hungary'], ['yu', 'Yugoslavia'], ['tr', 'Turkey'], ['ir', 'Iran'], ['iq', 'Iraq'],
    ['eg', 'Egypt'], ['sy', 'Syria'], ['pk', 'Pakistan'], ['br', 'Brazil'], ['ar', 'Argentina'],
    ['za', 'South Africa'], ['no', 'Norway'], ['dk', 'Denmark'], ['gr', 'Greece'], ['pt', 'Portugal'],
  ], true),
  list('manufacturers', 'Manufacturers', [], true),
  list('designers', 'Designers', [], true),
  list('families', 'Families', [], true),
  list('eras', 'Eras and generations', [
    'World War I', 'Interwar', 'World War II', 'Early Cold War', 'Late Cold War', 'Post-Cold War', 'Modern',
    ['mbt_gen_1', 'MBT generation 1'], ['mbt_gen_2', 'MBT generation 2'], ['mbt_gen_3', 'MBT generation 3'],
    ['mbt_gen_4', 'MBT generation 4'], ['jet_gen_1', 'Jet generation 1'], ['jet_gen_2', 'Jet generation 2'],
    ['jet_gen_3', 'Jet generation 3'], ['jet_gen_4', 'Jet generation 4'], ['jet_gen_5', 'Jet generation 5'],
  ], true),
  list('roles_tank', 'Tank roles', [
    'Light', 'Medium', 'Heavy', ['mbt', 'Main battle tank'], 'Tank destroyer',
    ['spg', 'Self-propelled gun'], 'Assault gun', ['ifv', 'Infantry fighting vehicle'],
    ['apc', 'Armored personnel carrier'], 'Tankette', 'Super-heavy',
  ], true),
  list('roles_aircraft', 'Aircraft roles', [
    'Fighter', 'Heavy fighter', 'Bomber', 'Dive bomber', 'Torpedo bomber', 'Attack', 'Interceptor',
    ['recon', 'Reconnaissance'], 'Transport', 'Trainer', 'Multirole', 'Night fighter', 'Maritime patrol',
    ['awacs', 'Airborne early warning'], 'Tanker',
  ], true),
  list('roles_gun', 'Gun roles', [], true),
  list('roles_engine', 'Engine roles', [], true),
  list('roles_conflict', 'Conflict roles', [], true),
  list('service_status', 'Service status', ['In service', 'Retired', 'Prototype only', 'Unknown']),
  list('outcomes', 'Outcomes', ['Victory', 'Defeat', 'Draw', 'Mixed', 'Inconclusive']),
  list('tank_mounts', 'Weapon mounts', [
    'Turret', 'Hull', 'Casemate', 'Sponson', 'Coaxial', 'Bow', 'Cupola', ['roof_aa', 'Roof / anti-aircraft'],
  ], true),
  list('stabilization', 'Stabilization', ['None', 'Vertical', 'Two-plane']),
  list('armor_zones', 'Armor zones', [
    'Hull upper front', 'Hull lower front', 'Hull side', 'Hull rear', 'Turret front', 'Mantlet',
    'Turret side', 'Turret rear', 'Roof', 'Floor', 'Superstructure front', 'Superstructure side',
  ], true),
  list('angle_refs', 'Angle measured from', ['Vertical', 'Horizontal']),
  list('armor_types', 'Armor types', [
    ['rha', 'RHA'], 'Cast', 'Face-hardened', 'Spaced', 'Composite', ['era', 'ERA'], ['nera', 'NERA'], 'Slat', 'Riveted', 'Welded', ['applique', 'Appliqué'],
  ], true),
  list('nbc', 'NBC protection', ['None', 'Collective', 'Overpressure', 'Unknown']),
  list('suspension', 'Suspension types', [], true),
  list('ordnance_categories', 'Ordnance categories', ['Bomb', 'Rocket', 'Missile', 'Torpedo', 'Pod', 'Drop tank']),
  list('self_sealing', 'Self-sealing tanks', ['Yes', 'Partial', 'No']),
  list('countermeasures', 'Countermeasures', ['Chaff', 'Flares', 'Towed decoy', ['rwr', 'Radar warning receiver'], ['mws', 'Missile warning system']], true),
  list('gun_types', 'Gun types', ['Rifled', 'Smoothbore', 'Howitzer', 'Autocannon', 'Machine gun', 'Recoilless', 'Launcher'], true),
  list('ammo_types', 'Ammunition types', [
    ['ap', 'AP'], ['apc', 'APC'], ['apbc', 'APBC'], ['apcbc', 'APCBC'], ['apcr', 'APCR / HVAP'], ['apds', 'APDS'],
    ['apfsds', 'APFSDS'], ['he', 'HE'], ['heat', 'HEAT'], ['hesh', 'HESH'], 'Smoke', 'Other',
  ], true),
  list('engine_types', 'Engine types', [
    'Petrol', 'Diesel', 'Multifuel', 'Gas turbine', 'Inline piston', 'Radial piston', 'Turbojet', 'Turbofan', 'Turboprop', 'Rocket',
  ], true),
  list('cooling', 'Cooling', ['Liquid', 'Air']),
  list('conflict_kinds', 'Conflict kinds', ['War', ['theater', 'Theater / campaign'], 'Battle', 'Operation']),
  list('yes_no', 'Yes / No', ['Yes', 'No']),
  list('steering_types', 'Steering types', [
    'Clutch-brake', 'Controlled differential', 'Double differential', 'Triple differential', 'Regenerative', 'Hydrostatic',
  ], true),
  list('fire_suppression', 'Fire suppression', [
    'None', 'Hand extinguishers', ['auto_engine', 'Automatic (engine)'], ['auto_engine_crew', 'Automatic (engine and crew)'],
  ]),
  list('loading', 'Loading', ['Manual', 'Autoloader']),
  list('traverse_drives', 'Turret drives', ['Manual', 'Hydraulic', 'Electric', 'Electro-hydraulic'], true),
  list('rangefinders', 'Rangefinders', ['None', 'Stadiametric', 'Coincidence', 'Stereoscopic', 'Laser'], true),
  list('night_vision', 'Night vision', ['None', 'Active infrared', 'Image intensifier', 'Thermal'], true),
  list('ammo_storage', 'Ammunition storage', ['Dry', 'Wet', 'Armored bins', 'Isolated with blow-out panels', 'Carousel'], true),
  list('variant_kinds', 'Variant kinds', [
    'Prototype', 'Sub-model', 'Specialized', 'Chassis derivative', 'Field modification', 'Upgrade kit',
  ], true),
  list('acquisition', 'Acquired by', ['New production', 'Purchase', 'Aid', 'Capture', 'Surplus', 'Transfer'], true),
];
