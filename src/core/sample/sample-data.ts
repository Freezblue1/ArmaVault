/**
 * Sample cards for development and demos (flagged is_sample, removable in one step).
 * Values follow the card type's fields: numbers in SI (helpers below), dates as "1943-04",
 * choices as labels, references as "@<sample key>", rows as arrays of objects.
 * Figures are commonly published values, entered as best effort.
 */
import { toSI } from '../units/units';

export type SampleValue = number | string | string[] | SampleRow[];
export type SampleRow = Record<string, SampleValue>;
export type SampleCard = { key: string; typeKey: string; name: string; data: Record<string, SampleValue> };

// Same conversion as typed values and filter input, so filter boundaries match exactly.
const mm = (x: number) => toSI(x, 'mm');
const t = (x: number) => toSI(x, 't');
const kmh = (x: number) => toSI(x, 'km_h');
const hp = (x: number) => toSI(x, 'hp_metric');
const kN = (x: number) => toSI(x, 'kN');
const km = (x: number) => toSI(x, 'km');

const DE = 'Germany (1933–45)';
const SU = 'Soviet Union';
const US = 'United States';
const GB = 'United Kingdom';

const conflict = (key: string, name: string, data: Record<string, SampleValue>): SampleCard => ({ key, typeKey: 'conflict', name, data });
const gun = (key: string, name: string, nation: string, caliberMm: number, calibers: number, type: string, ammo?: SampleRow[]): SampleCard => ({
  key, typeKey: 'gun', name,
  data: { nations: [nation], caliber: mm(caliberMm), barrel_calibers: calibers, gun_type: type, ...(ammo ? { ammunition: ammo } : {}) },
});
/** One round with penetration (mm) at each distance (m); plate angle left unset where tables mix angles. */
const round = (name: string, type: string, pen: [number, number][]): SampleRow => ({
  name, ammo_type: type, penetration: pen.map(([distance, p]) => ({ distance, penetration: mm(p) })),
});
const engine = (key: string, name: string, nation: string, type: string, config: string, power?: number, thrust?: number): SampleCard => ({
  key, typeKey: 'engine', name,
  data: { nations: [nation], engine_type: type, configuration: config, ...(power ? { power: hp(power) } : {}), ...(thrust ? { thrust_dry: kN(thrust) } : {}) },
});

type TankSpec = {
  key: string; name: string; nation: string; maker: string; family: string; role: string; era: string;
  entry: string; retired?: string; built: number; gun: string; rounds: number; upper: [number, number]; turret?: [number, number];
  engine: string; power: number; weight: number; speed: number; crew: number; engagements?: SampleRow[];
};
const tank = (s: TankSpec): SampleCard => ({
  key: s.key, typeKey: 'tank', name: s.name,
  data: {
    nations: [s.nation], manufacturers: [s.maker], family: s.family, role: s.role, eras: [s.era],
    service_entry: s.entry, ...(s.retired ? { retirement: s.retired } : {}), service_status: 'Retired', number_built: s.built,
    main_guns: [{ gun: `@${s.gun}`, mount: 'Turret', rounds: s.rounds }],
    armor: [
      { zone: 'Hull upper front', thickness: mm(s.upper[0]), angle: s.upper[1] },
      ...(s.turret ? [{ zone: 'Turret front', thickness: mm(s.turret[0]), angle: s.turret[1] }] : []),
    ],
    engines: [{ engine: `@${s.engine}`, count: 1, power_each: hp(s.power) }],
    combat_weight: t(s.weight), speed_road: kmh(s.speed), crew: s.crew,
    ...(s.engagements ? { engagements: s.engagements } : {}),
  },
});

type AircraftSpec = {
  key: string; name: string; nation: string; maker: string; family: string; role: string; eras: string[];
  entry: string; retired?: string; built: number; guns: SampleRow[]; ordnance?: SampleRow[]; defensive?: SampleRow[];
  engine: string; power?: number; thrust?: number; speed: number; speedAlt: number; ceiling: number; range: number; climb: number;
  crew: number; length: number; span: number; area: number; empty: number; loaded: number; mtow: number; engagements?: SampleRow[];
};
const aircraft = (s: AircraftSpec): SampleCard => ({
  key: s.key, typeKey: 'aircraft', name: s.name,
  data: {
    nations: [s.nation], manufacturers: [s.maker], family: s.family, role: s.role, eras: s.eras,
    service_entry: s.entry, ...(s.retired ? { retirement: s.retired } : {}), service_status: 'Retired', number_built: s.built,
    guns: s.guns, ...(s.ordnance ? { ordnance: s.ordnance } : {}), ...(s.defensive ? { defensive_guns: s.defensive } : {}),
    engines: [{ engine: `@${s.engine}`, count: 1, ...(s.power ? { power_each: hp(s.power) } : {}), ...(s.thrust ? { thrust_dry_each: kN(s.thrust) } : {}) }],
    max_speed: kmh(s.speed), max_speed_alt: s.speedAlt, ceiling: s.ceiling, range: km(s.range), climb_rate: s.climb,
    crew: s.crew, length: s.length, wingspan: s.span, wing_area: s.area, empty_weight: s.empty, loaded_weight: s.loaded, mtow: s.mtow,
    ...(s.engagements ? { engagements: s.engagements } : {}),
  },
});

const fought = (conflictKey: string, from: string, outcome: string): SampleRow => ({ conflict: `@${conflictKey}`, date_from: from, outcome });

export const SAMPLE_CARDS: SampleCard[] = [
  conflict('ww2', 'World War II', { kind: 'War', start: '1939-09-01', end: '1945-09-02', timeline_band: 'Yes' }),
  conflict('eastern', 'Eastern Front', { kind: 'Theater / campaign', part_of: '@ww2', start: '1941-06-22', end: '1945-05-09' }),
  conflict('kursk', 'Battle of Kursk', { kind: 'Battle', part_of: '@eastern', start: '1943-07-05', end: '1943-08-23', place: 'Kursk salient' }),
  conflict('overlord', 'Operation Overlord', { kind: 'Operation', part_of: '@ww2', start: '1944-06-06', end: '1944-08-30', place: 'Normandy' }),
  conflict('korea', 'Korean War', { kind: 'War', start: '1950-06-25', end: '1953-07-27', timeline_band: 'Yes' }),

  gun('kwk40', '7.5 cm KwK 40 L/48', DE, 75, 48, 'Rifled'),
  gun('stuk40', '7.5 cm StuK 40 L/48', DE, 75, 48, 'Rifled'),
  gun('kwk42', '7.5 cm KwK 42 L/70', DE, 75, 70, 'Rifled'),
  gun('kwk43', '8.8 cm KwK 43 L/71', DE, 88, 71, 'Rifled', [round('PzGr 39/43', 'APCBC', [[500, 185], [1000, 165]])]),
  gun('f34', '76 mm F-34', SU, 76.2, 41.5, 'Rifled', [round('BR-350A', 'APBC', [[500, 69], [1000, 61]])]),
  gun('zis5', '76 mm ZiS-5', SU, 76.2, 41.5, 'Rifled'),
  gun('zis53', '85 mm ZiS-S-53', SU, 85, 54.6, 'Rifled'),
  gun('d25t', '122 mm D-25T', SU, 122, 43, 'Rifled'),
  gun('m1a2', '76 mm M1A2', US, 76.2, 52, 'Rifled'),
  gun('m3_90', '90 mm M3', US, 90, 50, 'Rifled'),
  gun('qf75', 'Ordnance QF 75 mm', GB, 75, 36.5, 'Rifled'),
  gun('qf20', 'Ordnance QF 20-pounder', GB, 84, 66.7, 'Rifled'),
  gun('hispano', 'Hispano Mk II 20 mm', GB, 20, 88, 'Autocannon'),
  gun('browning50', 'M2 Browning .50', US, 12.7, 90, 'Machine gun'),
  gun('mg151', 'MG 151/20', DE, 20, 55, 'Autocannon'),
  gun('mg131', 'MG 131', DE, 13, 42, 'Machine gun'),
  gun('mg17', 'MG 17', DE, 7.92, 76, 'Machine gun'),
  gun('mg81z', 'MG 81Z', DE, 7.92, 60, 'Machine gun'),
  gun('vya23', 'VYa-23', SU, 23, 72, 'Autocannon'),
  gun('shvak', 'ShVAK 20 mm', SU, 20, 61, 'Autocannon'),
  gun('ubs', 'UBS 12.7 mm', SU, 12.7, 79, 'Machine gun'),
  gun('n37', 'N-37', SU, 37, 31, 'Autocannon'),
  gun('nr23', 'NR-23', SU, 23, 63, 'Autocannon'),

  engine('hl120', 'Maybach HL120 TRM', DE, 'Petrol', 'V12', 300),
  engine('hl230', 'Maybach HL230 P30', DE, 'Petrol', 'V12', 700),
  engine('v2', 'Kharkiv V-2', SU, 'Diesel', 'V12', 500),
  engine('v2k', 'Kharkiv V-2K', SU, 'Diesel', 'V12', 600),
  engine('v2is', 'Kharkiv V-2-IS', SU, 'Diesel', 'V12', 520),
  engine('gaa', 'Ford GAA', US, 'Petrol', 'V8', 500),
  engine('gaf', 'Ford GAF', US, 'Petrol', 'V8', 500),
  engine('meteor', 'Rolls-Royce Meteor', GB, 'Petrol', 'V12', 600),
  engine('merlin66', 'Rolls-Royce Merlin 66', GB, 'Inline piston', 'V12', 1720),
  engine('packard', 'Packard V-1650-7', US, 'Inline piston', 'V12', 1490),
  engine('bmw801', 'BMW 801 D-2', DE, 'Radial piston', '14-cylinder radial', 1700),
  engine('am38', 'Mikulin AM-38F', SU, 'Inline piston', 'V12', 1720),
  engine('vk105', 'Klimov VK-105PF2', SU, 'Inline piston', 'V12', 1290),
  engine('jumo211', 'Junkers Jumo 211J', DE, 'Inline piston', 'Inverted V12', 1400),
  engine('vk1', 'Klimov VK-1', SU, 'Turbojet', 'Centrifugal', undefined, 26.5),
  engine('j47', 'General Electric J47-GE-27', US, 'Turbojet', 'Axial', undefined, 26.3),

  tank({ key: 'pz4h', name: 'Panzer IV Ausf. H', nation: DE, maker: 'Krupp', family: 'Panzer IV', role: 'Medium', era: 'World War II',
    entry: '1943-04', retired: '1945', built: 3774, gun: 'kwk40', rounds: 87, upper: [80, 10], engine: 'hl120', power: 300,
    weight: 25, speed: 38, crew: 5, engagements: [fought('kursk', '1943-07-05', 'Mixed')] }),
  tank({ key: 'panther', name: 'Panther Ausf. A', nation: DE, maker: 'MAN', family: 'Panther', role: 'Medium', era: 'World War II',
    entry: '1943-08', retired: '1945', built: 2200, gun: 'kwk42', rounds: 79, upper: [80, 55], engine: 'hl230', power: 700,
    weight: 44.8, speed: 46, crew: 5, engagements: [fought('overlord', '1944-06-06', 'Defeat')] }),
  tank({ key: 'tiger2', name: 'Tiger II', nation: DE, maker: 'Henschel', family: 'Tiger', role: 'Heavy', era: 'World War II',
    entry: '1944-06', retired: '1945', built: 492, gun: 'kwk43', rounds: 86, upper: [150, 50], turret: [180, 9], engine: 'hl230', power: 700,
    weight: 69.8, speed: 41.5, crew: 5 }),
  tank({ key: 'stug', name: 'StuG III Ausf. G', nation: DE, maker: 'Alkett', family: 'StuG III', role: 'Assault gun', era: 'World War II',
    entry: '1942-12', retired: '1945', built: 8423, gun: 'stuk40', rounds: 54, upper: [80, 10], engine: 'hl120', power: 300,
    weight: 23.9, speed: 40, crew: 4, engagements: [fought('kursk', '1943-07-05', 'Mixed')] }),
  tank({ key: 't34', name: 'T-34 (1941)', nation: SU, maker: 'Kharkiv Locomotive Factory', family: 'T-34', role: 'Medium', era: 'World War II',
    entry: '1940', retired: '1958', built: 35000, gun: 'f34', rounds: 77, upper: [45, 60], turret: [45, 0], engine: 'v2', power: 500,
    weight: 26.5, speed: 53, crew: 4, engagements: [fought('kursk', '1943-07-12', 'Victory')] }),
  tank({ key: 't3485', name: 'T-34-85', nation: SU, maker: 'Factory No. 183', family: 'T-34', role: 'Medium', era: 'World War II',
    entry: '1944-02', retired: '1993', built: 55000, gun: 'zis53', rounds: 55, upper: [45, 60], engine: 'v2', power: 500,
    weight: 32, speed: 55, crew: 5, engagements: [fought('korea', '1950-06-25', 'Mixed')] }),
  tank({ key: 'kv1', name: 'KV-1', nation: SU, maker: 'Kirov Plant', family: 'KV', role: 'Heavy', era: 'World War II',
    entry: '1939-12', retired: '1945', built: 4775, gun: 'zis5', rounds: 111, upper: [75, 25], engine: 'v2k', power: 600,
    weight: 45, speed: 35, crew: 5 }),
  tank({ key: 'is2', name: 'IS-2', nation: SU, maker: 'Chelyabinsk Kirov Plant', family: 'IS', role: 'Heavy', era: 'World War II',
    entry: '1944-04', retired: '1995', built: 3854, gun: 'd25t', rounds: 28, upper: [120, 60], engine: 'v2is', power: 520,
    weight: 46, speed: 37, crew: 4 }),
  tank({ key: 'm4a3e8', name: 'M4A3E8 Sherman', nation: US, maker: 'Detroit Tank Arsenal', family: 'Sherman', role: 'Medium', era: 'World War II',
    entry: '1944-08', retired: '1957', built: 4542, gun: 'm1a2', rounds: 71, upper: [63, 47], engine: 'gaa', power: 500,
    weight: 33.7, speed: 42, crew: 5, engagements: [fought('korea', '1950-08-01', 'Victory')] }),
  tank({ key: 'm26', name: 'M26 Pershing', nation: US, maker: 'Detroit Tank Arsenal', family: 'Pershing', role: 'Heavy', era: 'World War II',
    entry: '1945-01', retired: '1951', built: 2212, gun: 'm3_90', rounds: 70, upper: [102, 46], engine: 'gaf', power: 500,
    weight: 41.9, speed: 40, crew: 5, engagements: [fought('korea', '1950-08-01', 'Victory')] }),
  tank({ key: 'cromwell', name: 'Cromwell', nation: GB, maker: 'Leyland Motors', family: 'Cromwell', role: 'Medium', era: 'World War II',
    entry: '1944-01', retired: '1955', built: 4016, gun: 'qf75', rounds: 64, upper: [64, 0], engine: 'meteor', power: 600,
    weight: 27.9, speed: 64, crew: 5, engagements: [fought('overlord', '1944-06-06', 'Victory')] }),
  tank({ key: 'centurion', name: 'Centurion Mk 3', nation: GB, maker: 'Vickers', family: 'Centurion', role: 'Medium', era: 'Early Cold War',
    entry: '1948', retired: '1975', built: 2833, gun: 'qf20', rounds: 65, upper: [76, 57], engine: 'meteor', power: 650,
    weight: 50, speed: 35, crew: 4, engagements: [fought('korea', '1950-11-15', 'Victory')] }),

  aircraft({ key: 'spit9', name: 'Spitfire Mk IX', nation: GB, maker: 'Supermarine', family: 'Spitfire', role: 'Fighter', eras: ['World War II'],
    entry: '1942-07', retired: '1955', built: 5656,
    guns: [{ gun: '@hispano', count: 2, location: 'Wings', rounds: 120 }, { gun: '@browning50', count: 2, location: 'Wings', rounds: 250 }],
    engine: 'merlin66', power: 1720, speed: 650, speedAlt: 6400, ceiling: 12700, range: 700, climb: 20,
    crew: 1, length: 9.47, span: 11.23, area: 22.48, empty: 2630, loaded: 3400, mtow: 4300,
    engagements: [fought('overlord', '1944-06-06', 'Victory')] }),
  aircraft({ key: 'p51d', name: 'P-51D Mustang', nation: US, maker: 'North American Aviation', family: 'Mustang', role: 'Fighter', eras: ['World War II'],
    entry: '1944-03', retired: '1957', built: 8156,
    guns: [{ gun: '@browning50', count: 6, location: 'Wings', rounds: 270 }],
    engine: 'packard', power: 1490, speed: 703, speedAlt: 7620, ceiling: 12800, range: 1650, climb: 16.3,
    crew: 1, length: 9.83, span: 11.28, area: 21.83, empty: 3232, loaded: 4175, mtow: 5490,
    engagements: [fought('korea', '1950-07-01', 'Victory')] }),
  aircraft({ key: 'fw190a8', name: 'Fw 190 A-8', nation: DE, maker: 'Focke-Wulf', family: 'Fw 190', role: 'Fighter', eras: ['World War II'],
    entry: '1944-02', retired: '1945', built: 6655,
    guns: [{ gun: '@mg151', count: 4, location: 'Wing roots and wings', rounds: 200 }, { gun: '@mg131', count: 2, location: 'Cowling', rounds: 475 }],
    engine: 'bmw801', power: 1700, speed: 652, speedAlt: 6000, ceiling: 10350, range: 800, climb: 15,
    crew: 1, length: 9.0, span: 10.51, area: 18.3, empty: 3200, loaded: 4417, mtow: 4900 }),
  aircraft({ key: 'il2', name: 'Il-2M', nation: SU, maker: 'Ilyushin', family: 'Il-2', role: 'Attack', eras: ['World War II'],
    entry: '1942-10', retired: '1954', built: 36183,
    guns: [{ gun: '@vya23', count: 2, location: 'Wings', rounds: 150 }],
    ordnance: [{ category: 'Bomb', name: 'FAB-100', mass_each: 100, count: 4 }, { category: 'Rocket', name: 'RS-82', mass_each: 6.8, count: 8 }],
    defensive: [{ gun: '@ubs', count: 1, position: 'Rear cockpit', rounds: 150 }],
    engine: 'am38', power: 1720, speed: 414, speedAlt: 1500, ceiling: 5500, range: 720, climb: 10.4,
    crew: 2, length: 11.6, span: 14.6, area: 38.5, empty: 4360, loaded: 6160, mtow: 6380,
    engagements: [fought('kursk', '1943-07-05', 'Victory')] }),
  aircraft({ key: 'yak3', name: 'Yak-3', nation: SU, maker: 'Yakovlev', family: 'Yak', role: 'Fighter', eras: ['World War II'],
    entry: '1944-07', retired: '1952', built: 4848,
    guns: [{ gun: '@shvak', count: 1, location: 'Engine', rounds: 120 }, { gun: '@ubs', count: 2, location: 'Cowling', rounds: 250 }],
    engine: 'vk105', power: 1290, speed: 646, speedAlt: 4100, ceiling: 10700, range: 650, climb: 18.5,
    crew: 1, length: 8.5, span: 9.2, area: 14.85, empty: 2105, loaded: 2692, mtow: 2697 }),
  aircraft({ key: 'ju87d', name: 'Ju 87 D', nation: DE, maker: 'Junkers', family: 'Ju 87', role: 'Dive bomber', eras: ['World War II'],
    entry: '1942-01', retired: '1945', built: 3639,
    guns: [{ gun: '@mg17', count: 2, location: 'Wings', rounds: 1000 }],
    ordnance: [{ category: 'Bomb', name: 'SC 500', mass_each: 500, count: 1 }, { category: 'Bomb', name: 'SC 50', mass_each: 50, count: 4 }],
    defensive: [{ gun: '@mg81z', count: 1, position: 'Rear cockpit', rounds: 2000 }],
    engine: 'jumo211', power: 1400, speed: 410, speedAlt: 3840, ceiling: 7290, range: 820, climb: 6,
    crew: 2, length: 11.5, span: 13.8, area: 31.9, empty: 3900, loaded: 5720, mtow: 6600,
    engagements: [fought('kursk', '1943-07-05', 'Mixed')] }),
  aircraft({ key: 'mig15', name: 'MiG-15bis', nation: SU, maker: 'Mikoyan-Gurevich', family: 'MiG-15', role: 'Fighter', eras: ['Early Cold War', 'Jet generation 1'],
    entry: '1950', retired: '1970', built: 13130,
    guns: [{ gun: '@n37', count: 1, location: 'Nose', rounds: 40 }, { gun: '@nr23', count: 2, location: 'Nose', rounds: 80 }],
    engine: 'vk1', thrust: 26.5, speed: 1076, speedAlt: 0, ceiling: 15500, range: 1310, climb: 50,
    crew: 1, length: 10.1, span: 10.08, area: 20.6, empty: 3580, loaded: 4960, mtow: 6105,
    engagements: [fought('korea', '1950-11-01', 'Mixed')] }),
  aircraft({ key: 'f86f', name: 'F-86F Sabre', nation: US, maker: 'North American Aviation', family: 'Sabre', role: 'Fighter', eras: ['Early Cold War', 'Jet generation 1'],
    entry: '1952', retired: '1965', built: 2239,
    guns: [{ gun: '@browning50', count: 6, location: 'Nose', rounds: 300 }],
    engine: 'j47', thrust: 26.3, speed: 1106, speedAlt: 0, ceiling: 15100, range: 1100, climb: 46,
    crew: 1, length: 11.4, span: 11.3, area: 26.8, empty: 5046, loaded: 6894, mtow: 8234,
    engagements: [fought('korea', '1952-06-01', 'Victory')] }),
];

/** Well-known relations between samples (Phase 3 design §8): "from ‹type› to", by sample key. */
export const SAMPLE_RELATIONS: { from: string; type: string; to: string }[] = [
  { from: 't3485', type: 'variant_of', to: 't34' },
  { from: 'is2', type: 'successor_of', to: 'kv1' },
  { from: 'centurion', type: 'successor_of', to: 'cromwell' },
  { from: 'm26', type: 'successor_of', to: 'm4a3e8' },
  { from: 'panther', type: 'successor_of', to: 'pz4h' },
  { from: 'spit9', type: 'designed_to_counter', to: 'fw190a8' },
  { from: 'mig15', type: 'faced_in_combat', to: 'f86f' },
  { from: 'p51d', type: 'faced_in_combat', to: 'fw190a8' },
  { from: 't34', type: 'faced_in_combat', to: 'pz4h' },
];
