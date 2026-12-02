import type { Repositories } from '../../src/core/repo';
import type { CardData, FuzzyDate } from '../../src/core/domain/types';

const d = (y: number, m?: number): { v: FuzzyDate } => ({ v: m ? { y, m } : { y } });

/** A small, hand-checked set of cards for library query tests. Returns ids by short name. */
export async function makeLibraryFixture(repos: Repositories): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const make = async (key: string, typeKey: string, name: string, data: CardData = {}) => {
    ids[key] = (await repos.cards.create({ typeKey, name, data })).id;
  };
  await make('ww2', 'conflict', 'World War II', { kind: { v: 'war' } });
  await make('eastern', 'conflict', 'Eastern Front', { part_of: { v: ids.ww2! } });
  await make('kursk', 'conflict', 'Battle of Kursk', { part_of: { v: ids.eastern! } });
  await make('kwk40', 'gun', '7.5 cm KwK 40', { caliber: { v: 0.075 }, gun_type: { v: 'rifled' } });
  await make('kwk42', 'gun', '7.5 cm KwK 42', { caliber: { v: 0.075 }, gun_type: { v: 'rifled' } });
  await make('kwk43', 'gun', '8.8 cm KwK 43', { caliber: { v: 0.088 }, gun_type: { v: 'rifled' } });
  await make('f34', 'gun', '76 mm F-34', { caliber: { v: 0.0762 }, gun_type: { v: 'rifled' } });
  await make('mg34', 'gun', 'MG 34', { caliber: { v: 0.00792 }, gun_type: { v: 'machine_gun' } });

  const tank = (o: {
    nation: string; role: string; entry?: { v: FuzzyDate }; retired?: { v: FuzzyDate }; status?: string; gun: string;
    upper?: [number, number]; turret?: [number, number]; extra?: CardData;
  }): CardData => {
    const data: CardData = {
      nations: { v: [o.nation] },
      role: { v: o.role },
      main_guns: { v: [{ _id: 'mg', gun: { v: ids[o.gun]! } }] },
      secondary_weapons: { v: [{ _id: 'sw', gun: { v: ids.mg34! }, count: { v: 1 } }] },
      ...o.extra,
    };
    if (o.entry) data.service_entry = o.entry;
    if (o.retired) data.retirement = o.retired;
    if (o.status) data.service_status = { v: o.status };
    const armor = [];
    if (o.upper) armor.push({ _id: 'up', zone: { v: 'hull_upper_front' }, thickness: { v: o.upper[0] }, angle: { v: o.upper[1] } });
    if (o.turret) armor.push({ _id: 'tu', zone: { v: 'turret_front' }, thickness: { v: o.turret[0] }, angle: { v: o.turret[1] } });
    if (armor.length) data.armor = { v: armor };
    return data;
  };

  await make('pz4h', 'tank', 'Panzer IV Ausf. H', tank({
    nation: 'de_1933', role: 'medium', entry: d(1943, 4), retired: d(1945), status: 'retired', gun: 'kwk40', upper: [0.08, 10],
    extra: { engagements: { v: [{ _id: 'e1', conflict: { v: ids.kursk! }, outcome: { v: 'mixed' } }] }, speed_road: { v: 38 / 3.6 } },
  }));
  await make('panther', 'tank', 'Panther Ausf. A', tank({
    nation: 'de_1933', role: 'medium', entry: d(1943, 8), retired: d(1945), status: 'retired', gun: 'kwk42', upper: [0.08, 55],
    extra: { speed_road: { v: 46 / 3.6 } },
  }));
  await make('stug', 'tank', 'StuG III Ausf. G', tank({ nation: 'de_1933', role: 'assault_gun', entry: d(1942, 12), retired: d(1945), gun: 'kwk40' }));
  await make('tiger2', 'tank', 'Tiger II', tank({ nation: 'de_1933', role: 'heavy', entry: d(1944, 7), retired: d(1945), gun: 'kwk43', upper: [0.15, 50] }));
  await make('t34', 'tank', 'T-34 (1941)', tank({ nation: 'su', role: 'medium', entry: d(1940), retired: d(1958), gun: 'f34', upper: [0.045, 60] }));
  await make('old', 'tank', 'Fixture Medium 41', tank({ nation: 'de_1933', role: 'medium', entry: d(1938), retired: d(1941), gun: 'kwk40' }));
  await make('proto', 'tank', 'Prototype X', tank({ nation: 'de_1933', role: 'medium', entry: d(1943), status: 'prototype_only', gun: 'kwk42' }));
  await make('undated', 'tank', 'Undated Medium', tank({ nation: 'de_1933', role: 'medium', gun: 'kwk42' }));
  await make('leo2', 'tank', 'Leopard 2', tank({ nation: 'de', role: 'mbt', entry: d(1979), status: 'in_service', gun: 'kwk43' }));
  await make('turret', 'tank', 'Turret Thick', tank({
    nation: 'de_1933', role: 'medium', entry: d(1943), retired: d(1945), gun: 'kwk40', upper: [0.05, 0], turret: [0.1, 0],
  }));
  return ids;
}
