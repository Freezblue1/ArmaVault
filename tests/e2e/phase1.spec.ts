import { expect, test, type Page } from '@playwright/test';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function typeRich(page: Page, key: string, text: string, mention?: string) {
  const box = page.getByTestId(`field-${key}`).getByRole('textbox');
  await box.click();
  await page.keyboard.type(text);
  if (mention) {
    await page.keyboard.type(` @${mention.split(" ")[0]}`);
    await page.getByRole('listbox', { name: 'Mention a card' }).getByRole('option', { name: mention }).waitFor();
    await page.keyboard.press('Enter');
  }
  await page.getByTestId('gallery').click({ position: { x: 4, y: 4 } }); // blur saves
}

async function fillBf109(page: Page) {
  const u = ui(page);
  await u.newCard('Aircraft', 'aircraft', 'Bf 109 G-6');
  await u.list(u.field('alt_names'), ['Me 109 G-6']);
  await u.type(u.field('nickname'), 'Gustav');
  await u.choose(u.field('nations'), ['Germany (1933–45)'], { multi: true });
  await u.choose(u.field('manufacturers'), ['Messerschmitt'], { add: true, multi: true });
  await u.choose(u.field('designers'), ['Willy Messerschmitt'], { add: true, multi: true });
  await u.choose(u.field('family'), ['Bf 109'], { add: true });
  await u.choose(u.field('role'), ['Fighter']);
  await u.choose(u.field('eras'), ['World War II'], { multi: true });
  await u.type(u.field('service_entry'), '1943-02');
  await u.choose(u.field('service_status'), ['Retired']);
  await u.type(u.field('number_built'), '~12000');
  await u.addRow('operators');
  await u.choose(u.cell('operators', 0, 'nation'), ['Germany (1933–45)']);
  await u.type(u.cell('operators', 0, 'from'), '1943');
  await u.type(u.cell('operators', 0, 'to'), '1945');
  await typeRich(page, 'history', 'Most-produced variant of the Bf 109.');
  await u.addRow('engagements');
  await u.link(u.cell('engagements', 0, 'conflict'), 'Defence of the Reich', 'Conflict');
  await u.type(u.cell('engagements', 0, 'date_from'), '1943');
  await u.choose(u.cell('engagements', 0, 'outcome'), ['Defeat']);
  await u.list(u.field('strengths'), ['Climb rate']);
  await u.list(u.field('weaknesses'), ['Narrow-track landing gear']);
  await u.type(u.field('rating'), '7.5');
  await u.addRow('guns');
  await u.link(u.cell('guns', 0, 'gun'), 'MG 151/20', 'Gun');
  await u.type(u.cell('guns', 0, 'count'), '1');
  await u.type(u.cell('guns', 0, 'location'), 'Engine');
  await u.type(u.cell('guns', 0, 'rounds'), '150');
  await u.addRow('guns');
  await u.link(u.cell('guns', 1, 'gun'), 'MG 131', 'Gun');
  await u.type(u.cell('guns', 1, 'count'), '2');
  await u.type(u.cell('guns', 1, 'location'), 'Cowling');
  await u.type(u.cell('guns', 1, 'rounds'), '300');
  await u.addRow('ordnance');
  await u.choose(u.cell('ordnance', 0, 'category'), ['Bomb']);
  await u.type(u.cell('ordnance', 0, 'name'), 'SC 250');
  await u.type(u.cell('ordnance', 0, 'mass_each'), '250');
  await u.type(u.cell('ordnance', 0, 'count'), '1');
  await u.type(u.field('max_payload'), '250');
  await u.type(u.field('hardpoints'), '1');
  await u.type(u.field('armor_notes'), 'Pilot back armor');
  await u.choose(u.field('self_sealing'), ['Yes']);
  await u.addRow('engines');
  await u.link(u.cell('engines', 0, 'engine'), 'DB 605 A', 'Engine');
  await u.type(u.cell('engines', 0, 'count'), '1');
  await u.type(u.cell('engines', 0, 'power_each'), '1475');
  await u.type(u.field('max_speed'), '630');
  await u.type(u.field('max_speed_alt'), '6600');
  await u.type(u.field('ceiling'), '12000');
  await u.type(u.field('range'), '850');
  await u.type(u.field('climb_rate'), '17');
  await u.type(u.field('crew'), '1');
  await u.type(u.field('length'), '9.02');
  await u.type(u.field('wingspan'), '9.92');
  await u.type(u.field('height'), '2.6');
  await u.type(u.field('wing_area'), '16.05');
  await u.type(u.field('empty_weight'), '2247');
  await u.type(u.field('loaded_weight'), '3148');
  await u.type(u.field('mtow'), '3400');
}

async function fillTiger(page: Page) {
  const u = ui(page);
  await u.newCard('Tank', 'tank', 'Tiger I');
  await u.list(u.field('alt_names'), ['Pz.Kpfw. VI Ausf. E', 'Sd.Kfz. 181']);
  await u.type(u.field('nickname'), 'Tiger');
  await u.choose(u.field('nations'), ['Germany (1933–45)'], { multi: true });
  await u.choose(u.field('manufacturers'), ['Henschel'], { add: true, multi: true });
  await u.choose(u.field('designers'), ['Erwin Aders'], { add: true, multi: true });
  await u.choose(u.field('family'), ['Tiger'], { add: true });
  await u.choose(u.field('role'), ['Heavy']);
  await u.choose(u.field('eras'), ['World War II'], { multi: true });
  await u.type(u.field('design_start'), '1937');
  await u.type(u.field('first_prototype'), '1942-04-20');
  await u.type(u.field('service_entry'), '1942-08');
  await u.type(u.field('retirement'), '1945');
  await u.choose(u.field('service_status'), ['Retired']);
  await u.type(u.field('number_built'), '1,347');
  await u.addRow('operators');
  await u.choose(u.cell('operators', 0, 'nation'), ['Germany (1933–45)']);
  await u.type(u.cell('operators', 0, 'from'), '1942');
  await u.type(u.cell('operators', 0, 'to'), '1945');
  await typeRich(page, 'history', 'Heavy tank of the Wehrmacht. Often met alongside', 'Bf 109 G-6');
  await u.addRow('engagements');
  await u.link(u.cell('engagements', 0, 'conflict'), 'Battle of Kursk', 'Conflict');
  await u.type(u.cell('engagements', 0, 'date_from'), '1943-07-05');
  await u.type(u.cell('engagements', 0, 'date_to'), '1943-07-16');
  await u.type(u.cell('engagements', 0, 'place'), 'Kursk salient');
  await u.choose(u.cell('engagements', 0, 'outcome'), ['Mixed']);
  await u.list(u.field('strengths'), ['Thick frontal armor', 'Accurate 88 mm gun']);
  await u.list(u.field('weaknesses'), ['Mechanical reliability']);
  await u.type(u.field('rating'), '8');
  // Offensive armament
  await u.addRow('main_guns');
  await u.link(u.cell('main_guns', 0, 'gun'), '8.8 cm KwK 36', 'Gun');
  await u.choose(u.cell('main_guns', 0, 'mount'), ['Turret']);
  await u.type(u.cell('main_guns', 0, 'rounds'), '92');
  await u.addRow('secondary_weapons');
  await u.link(u.cell('secondary_weapons', 0, 'gun'), 'MG 34', 'Gun');
  await u.type(u.cell('secondary_weapons', 0, 'count'), '2');
  await u.choose(u.cell('secondary_weapons', 0, 'mount'), ['Coaxial']);
  await u.type(u.cell('secondary_weapons', 0, 'rounds'), '4500');
  await u.type(u.field('ammo_stowage'), '92');
  await u.type(u.field('fire_control'), 'TZF 9b sight');
  await u.choose(u.field('stabilization'), ['None']);
  // Armor
  const armor: [string, string, string, string?][] = [
    ['Hull upper front', '100', '8'],
    ['Turret front', '100', '8'],
    ['Hull side', '80', '0'],
    ['Roof', '25', '90', 'Horizontal'],
  ];
  for (const [i, [zone, t, a, ref]] of armor.entries()) {
    await u.addRow('armor');
    await u.choose(u.cell('armor', i, 'zone'), [zone]);
    await u.type(u.cell('armor', i, 'thickness'), t);
    await u.type(u.cell('armor', i, 'angle'), a);
    if (ref) await u.choose(u.cell('armor', i, 'angle_ref'), [ref]);
  }
  await u.choose(u.field('armor_types'), ['RHA', 'Face-hardened'], { multi: true });
  await u.choose(u.field('nbc'), ['None']);
  // Mobility
  await u.addRow('engines');
  await u.link(u.cell('engines', 0, 'engine'), 'Maybach HL230 P45', 'Engine');
  await u.type(u.cell('engines', 0, 'count'), '1');
  await u.type(u.cell('engines', 0, 'power_each'), '700');
  await u.type(u.field('combat_weight'), '57');
  await u.type(u.field('speed_road'), '45');
  await u.type(u.field('speed_offroad'), '20');
  await u.type(u.field('range_road'), '195');
  await u.type(u.field('range_offroad'), '110');
  await u.choose(u.field('suspension'), ['Torsion bar'], { add: true });
  await u.type(u.field('ground_pressure'), '1.04');
  await u.type(u.field('transmission'), 'Maybach Olvar');
  await u.type(u.field('crew'), '5');
  await u.type(u.field('length_hull'), '6.316');
  await u.type(u.field('length_gun'), '8.45');
  await u.type(u.field('width'), '3.56');
  await u.type(u.field('height'), '3.0');

  // The gun card, reached from the Tiger's main gun row
  await u.cell('main_guns', 0, 'gun').getByRole('link', { name: '8.8 cm KwK 36' }).click();
  await expect(page.getByTestId('card-name')).toHaveText('8.8 cm KwK 36');
  await u.type(u.field('caliber'), '88');
  await u.type(u.field('barrel_calibers'), '56');
  await u.choose(u.field('gun_type'), ['Rifled']);
  await u.addRow('ammunition');
  await u.type(u.cell('ammunition', 0, 'name'), 'PzGr. 39');
  await u.choose(u.cell('ammunition', 0, 'ammo_type'), ['APCBC']);
  await u.type(u.cell('ammunition', 0, 'projectile_mass'), '10.2');
  await u.type(u.cell('ammunition', 0, 'muzzle_velocity'), '773');
  await page.getByTestId('expand-ammunition-0-penetration').click();
  for (const [i, [d, a, p]] of [['100', '30', '120'], ['1000', '30', '100']].entries()) {
    await u.addRow('ammunition-0-penetration');
    await u.type(u.cell('ammunition-0-penetration', i, 'distance'), d!);
    await u.type(u.cell('ammunition-0-penetration', i, 'plate_angle'), a!);
    await u.type(u.cell('ammunition-0-penetration', i, 'penetration'), p!);
  }
}

test('Phase 1 acceptance: full Tiger I and Bf 109 G-6 survive a restart', async () => {
  test.setTimeout(900_000);
  app = await launchApp();
  await fillBf109(app.page);
  await fillTiger(app.page);

  app = await app.restart();
  const page = app.page;
  const u = ui(page);

  // Tiger I
  await u.open('Tiger I');
  const tiger: Record<string, string> = {
    alt_names: 'Sd.Kfz. 181', nickname: 'Tiger', nations: 'Germany (1933–45)', manufacturers: 'Henschel',
    designers: 'Erwin Aders', family: 'Tiger', role: 'Heavy', eras: 'World War II', design_start: '1937',
    first_prototype: '20 Apr 1942', service_entry: 'Aug 1942', retirement: '1945', service_status: 'Retired',
    number_built: '1,347', strengths: 'Accurate 88 mm gun', weaknesses: 'Mechanical reliability', rating: '8.0',
    ammo_stowage: '92', fire_control: 'TZF 9b sight', stabilization: 'None', armor_types: 'Face-hardened', nbc: 'None',
    combat_weight: '57 t', power_to_weight: '12.28 hp/t', speed_road: '45 km/h', speed_offroad: '20 km/h',
    range_road: '195 km', range_offroad: '110 km', suspension: 'Torsion bar', ground_pressure: '1.04 kg/cm²',
    transmission: 'Maybach Olvar', crew: '5', length_hull: '6.316 m', length_gun: '8.45 m', width: '3.56 m', height: '3 m',
  };
  for (const [key, text] of Object.entries(tiger)) await expect(u.field(key), key).toContainText(text);
  await expect(u.cell('operators', 0, 'from')).toContainText('1942');
  await expect(u.cell('engagements', 0, 'conflict')).toContainText('Battle of Kursk');
  await expect(u.cell('engagements', 0, 'date_to')).toContainText('16 Jul 1943');
  await expect(u.cell('engagements', 0, 'outcome')).toContainText('Mixed');
  await expect(u.cell('main_guns', 0, 'gun')).toContainText('8.8 cm KwK 36');
  await expect(u.cell('main_guns', 0, 'rounds')).toContainText('92');
  await expect(u.cell('secondary_weapons', 0, 'count')).toContainText('2');
  await expect(u.cell('armor', 0, 'effective')).toContainText('100.98 mm');
  await expect(u.cell('armor', 2, 'effective')).toContainText('80.00 mm');
  await expect(u.cell('armor', 3, 'effective')).toContainText('25.00 mm');
  await expect(u.cell('engines', 0, 'power_each')).toContainText('700 hp');
  await expect(u.field('history')).toContainText('Heavy tank of the Wehrmacht.');
  await expect(u.field('history').getByRole('link', { name: 'Bf 109 G-6' })).toBeVisible();

  // Bf 109 G-6
  await u.open('Bf 109 G-6');
  const bf: Record<string, string> = {
    alt_names: 'Me 109 G-6', nickname: 'Gustav', manufacturers: 'Messerschmitt', designers: 'Willy Messerschmitt',
    family: 'Bf 109', role: 'Fighter', service_entry: 'Feb 1943', number_built: '~12,000', rating: '7.5',
    max_payload: '250 kg', hardpoints: '1', armor_notes: 'Pilot back armor', self_sealing: 'Yes',
    max_speed: '630 km/h', max_speed_alt: '6,600 m', ceiling: '12,000 m', range: '850 km', climb_rate: '17 m/s',
    wing_loading: '196.1 kg/m²', thrust_to_weight: '—', power_to_weight: '468.55 hp/t', crew: '1', length: '9.02 m',
    wingspan: '9.92 m', height: '2.6 m', wing_area: '16.05 m²', empty_weight: '2,247 kg', loaded_weight: '3,148 kg',
    mtow: '3,400 kg', history: 'Most-produced variant',
  };
  for (const [key, text] of Object.entries(bf)) await expect(u.field(key), key).toContainText(text);
  await expect(u.cell('guns', 1, 'gun')).toContainText('MG 131');
  await expect(u.cell('guns', 1, 'rounds')).toContainText('300');
  await expect(u.cell('ordnance', 0, 'category')).toContainText('Bomb');
  await expect(u.cell('engines', 0, 'engine')).toContainText('DB 605 A');
  await expect(u.cell('engagements', 0, 'conflict')).toContainText('Defence of the Reich');

  // The gun card and its back-link
  await u.open('8.8 cm KwK 36');
  await expect(u.field('caliber')).toContainText('88 mm');
  await expect(u.field('barrel_calibers')).toContainText('56');
  await expect(u.cell('ammunition', 0, 'ammo_type')).toContainText('APCBC');
  await page.getByTestId('expand-ammunition-0-penetration').click();
  await expect(u.cell('ammunition-0-penetration', 1, 'distance')).toContainText('1,000 m');
  await expect(u.cell('ammunition-0-penetration', 0, 'penetration')).toContainText('120 mm');
  const panel = page.getByTestId('linked-panel');
  await expect(panel.getByRole('group', { name: 'Tanks via Main guns › Gun' }).getByRole('link', { name: 'Tiger I' })).toBeVisible();
});
