# Tank template in twelve sections — design

Date: 2026-12-17. Status: approved approach ("mixed"), design awaiting the owner's approval.

## 1. Intent

The owner wants every Tank card to follow one research outline, in their order, so each tank
can be filled in the same way and nothing on the outline is forgotten. The outline has twelve
sections (Identity and history, Basic specs, Mobility, Armor, Firepower, Crew and ergonomics,
Combat record, Variants and derivatives, Operators and exports, Modernizations and conversions,
Comparison and assessment, Legacy and preservation), each with a bullet list of what to cover.
The owner's outline is copied verbatim in Appendix A.

## 2. Goals, non-goals, anti-goals

**Goals**
- The Tank card shows exactly the twelve sections, in the owner's order and with the owner's names.
- Every measurable bullet (one you'd compare, sort or filter on) is a typed field with units.
- Every section ends with one notes box (rich text) for the narrative bullets. While the box is
  empty, the section's bullet list shows inside it as grey guide text.
- Values already on Tank cards stay where the owner can see them, with nothing lost.
- A section with nothing filled in on a card starts collapsed.

**Non-goals**
- Aircraft, Gun, Engine and Conflict cards don't change (they keep the shared sections).
- Wikipedia import doesn't learn the new fields; it keeps filling the ones it fills today.
- The sample cards get no new values.

**Anti-goals** (a failure even if everything else works)
- Any value on an existing Tank card becomes invisible or is lost.
- The same fact has two homes on one card (a field and a relation, or a tank field and a Gun-card
  field), so the two can disagree.
- An owner's own sections, fields, renamed labels or hidden fields on Tank vanish.

## 3. How it works today (constraints)

- A card type is a list of sections (`field_group`) linked through `card_type_group`. Tank links
  six sections shared with other types (`identity`, `origin`, `service`, `history`,
  `track_record`, `assessment`) and four of its own (`tank_offense`, `tank_defense`,
  `tank_mobility`, `tank_crew_dims`). Code: `src/core/builtin/types/tank.ts`, `groups.ts`.
- **Values are stored in `card.data` by field key, not by section.** A field keeps its values
  when it moves to another section as long as its key stays the same. Wikipedia import,
  comparison, filters and table columns also work by key.
- `installBuiltins` (`src/core/builtin/install.ts`) runs at every start. It inserts missing
  lists, items, sections, fields and type–section links, updates a built-in field's kind/config/help
  from code, and never removes anything. It keeps an owner's label, hidden flag and order.
- The owner can add their own sections and fields to a built-in type (Phase 6B type editor).
- Relations already exist for lineage and rivals: Successor of / Predecessor of, Variant of,
  Derived from, Prototype of, Shares chassis with, Faced in combat, Designed to counter.
- Caliber, barrel length, gun type, muzzle velocity, ammunition and penetration tables live on the
  **Gun** card; a tank's Main guns rows link to Gun cards. Engine power lives on Engine cards and
  in the tank's Engines rows.
- Rich text uses Tiptap 3.35.1. `@tiptap/extensions` (which holds `Placeholder`) is already
  installed as a dependency of the starter kit.
- Section collapse is remembered per type in `localStorage` (`armory.sections.<type>`).

## 4. Approaches

| | Approach | Trade-off |
|---|---|---|
| A | Every bullet a field (~90 fields) | Everything comparable, but a huge form, and prose bullets ("crew opinions", "film appearances") make poor fields. |
| B | Every section one notes box with the bullets as guide text, plus today's fields | Quick and flexible, but nothing new can be compared or filtered. |
| **C (chosen)** | **Mixed**: typed fields for what you'd compare, sort or filter; one notes box per section for the rest, with the bullets as guide text | Moderate form size; the comparable things are comparable. |

The owner picked C.

## 5. The twelve sections

Twelve new built-in sections used only by Tank. Field keys marked *new* are new; every other key
is today's key, moved, so its values come along. Labels below are the labels the owner sees.
"Notes" fields are rich text with the guide text listed in Appendix A for that section. Each is
labelled with its section's name ("Mobility notes", "Armor notes"…), because labels must be unique
on a type and the column, tile and filter pickers list fields by label (*my call*).

**1. Identity and history** (`tank_s01_identity`)
- Other designations, prototype and pilot names — `alt_names` (multi-text)
- Nicknames — `nickname`
- Role — `role`; Nations of origin — `nations`; Family / lineage — `family`; Era — `eras`
- Manufacturers — `manufacturers`; Design team — `designers`
- Design start — `design_start`; First prototype — `first_prototype`; Service entry —
  `service_entry`; Retirement — `retirement`; Service status — `service_status`
- Production start — `production_start` *new* (date); Production end — `production_end` *new*
- Number built — `number_built`; Unit cost — `unit_cost` *new* (text, e.g. "$46,000 (1944)")
- Production by factory — `production` *new* (rows: Factory [manufacturers list], From, To,
  Built [count], Notes)
- Notes — `history` (today's History text)

**2. Basic specs** (`tank_s02_specs`)
- Crew — `crew`; Crew positions — `crew_positions` *new* (multi-text)
- Combat weight — `combat_weight`; Empty weight — `empty_weight` *new* (t)
- Length (hull) — `length_hull`; Length (with gun) — `length_gun`; Width — `width`;
  Height — `height`; Ground clearance — `ground_clearance` *new* (m)
- Ground pressure — `ground_pressure`
- Notes — `specs_notes` *new*

**3. Mobility** (`tank_s03_mobility`)
- Engines — `engines` (rows; adds columns Power, net — `power_net` *new* (hp) and Torque —
  `torque` *new* (N·m); today's "Power (each)" stays and is labelled "Power, gross (each)")
- Transmission — `transmission`; Gears forward — `gears_forward` *new*; Gears reverse —
  `gears_reverse` *new*; Steering — `steering` *new* (choice: Clutch-brake, Controlled
  differential, Double differential, Triple differential, Regenerative, Hydrostatic)
- Power-to-weight — `power_to_weight` (computed, as today)
- Top speed (road / off-road) — `speed_road`, `speed_offroad`
- Range (road / off-road) — `range_road`, `range_offroad`
- Fuel capacity — `fuel_capacity` *new* (L); Fuel consumption — `fuel_consumption` *new*
  (L/100 km, road)
- Suspension — `suspension`; Track width — `track_width` *new* (mm); Road wheels per side —
  `road_wheels` *new*
- Gradient — `gradient` *new* (%); Side slope — `side_slope` *new* (%); Trench — `trench` *new*
  (m); Vertical step — `vertical_step` *new* (m); Fording — `fording` *new* (m); Fording with
  snorkel — `fording_snorkel` *new* (m)
- Turning radius — `turning_radius` *new* (m); Pivot steer — `pivot_steer` *new* (yes/no);
  Amphibious — `amphibious` *new* (yes/no); Air-transportable — `air_transportable` *new* (yes/no)
- Engine change time — `engine_change_time` *new* (h)
- Notes — `mobility_notes` *new*

**4. Armor** (`tank_s04_armor`)
- Armor zones — `armor` (rows, as today: zone, thickness, angle, angle from, effective,
  RHAe vs KE/CE, notes)
- Armor types — `armor_types` (list gains Welded and Appliqué)
- Weak points — `weak_points` *new* (multi-text)
- Active protection — `active_protection`
- NBC protection — `nbc`; Fire suppression — `fire_suppression` *new* (choice: None, Hand
  extinguishers, Automatic (engine), Automatic (engine and crew))
- Notes — `armor_notes` *new*

**5. Firepower** (`tank_s05_firepower`)
- Main guns — `main_guns` (rows linking Gun cards, as today; caliber, barrel length, muzzle
  velocity, ammunition and penetration tables stay on the Gun card)
- Ammunition carried — `ammo_stowage` (the total; the mix by round type goes in the notes)
- Loading — `loading` *new* (choice: Manual, Autoloader); Reload time — `reload_time` *new* (s);
  Practical rate of fire — `practical_rof` *new* (rounds/min; a new key so it doesn't
  collide with the Gun card's `rate_of_fire` or its Wikipedia mapping)
- Elevation — `elevation` *new* (°); Depression — `depression` *new* (°)
- Turret drive — `traverse_drive` *new* (choice: Manual, Hydraulic, Electric,
  Electro-hydraulic); Full traverse time — `traverse_time` *new* (s for 360°)
- Stabilization — `stabilization` (None, Vertical, Two-plane, as today)
- Fire control — `fire_control`; Rangefinder — `rangefinder` *new* (choice: None,
  Stadiametric, Coincidence, Stereoscopic, Laser); Night vision — `night_vision` *new*
  (multi-choice: None, Active infrared, Image intensifier, Thermal)
- Secondary weapons — `secondary_weapons`; Smoke dischargers — `smoke`
- Notes — `firepower_notes` *new*

**6. Crew and ergonomics** (`tank_s06_crew`)
- Radio — `radio` *new* (text)
- Ammunition storage — `ammo_storage` *new* (choice: Dry, Wet, Armored bins, Isolated with
  blow-out panels, Carousel); Where the ammunition sits — `ammo_location` *new* (text)
- Notes — `crew_notes` *new*

**7. Combat record** (`tank_s07_combat`)
- Engagements — `engagements` (rows, as today)
- Notes — `assessment` (today's Track record "Assessment" text)

**8. Variants and derivatives** (`tank_s08_variants`)
- Variants — `variants` *new* (rows: Name, Kind [Prototype, Sub-model, Specialized, Chassis
  derivative, Field modification, Upgrade kit], Built [count], Notes)
- Notes — `variants_notes` *new*

**9. Operators and exports** (`tank_s09_operators`)
- Operators — `operators` (rows; adds columns Quantity — `quantity` *new* (count) and Acquired —
  `acquired` *new* (choice: New production, Purchase, Aid, Capture, Surplus, Transfer))
- Notes — `operators_notes` *new*

**10. Modernizations and conversions** (`tank_s10_upgrades`)
- Modernizations — `upgrades` *new* (rows: Name, By [text], Year [date], Converted [count],
  Changes [text])
- Notes — `upgrades_notes` *new*

**11. Comparison and assessment** (`tank_s11_assessment`)
- Strengths — `strengths`; Weaknesses — `weaknesses`; My rating — `rating`
- Notes — `personal_notes`

**12. Legacy and preservation** (`tank_s12_legacy`)
- Surviving vehicles — `survivors` *new* (rows: Where [text], Nation [nations list], Running
  [yes/no], Notes)
- Notes — `legacy_notes` *new*

**One home per fact** (*my calls*). Fuel and engine type come from the linked Engine card
(its `engine_type`), not a tank field. Caliber, gun type, muzzle velocity, ammunition types and
penetration stay on the Gun card. Number built is the total that comparisons use; the production
rows are its breakdown by factory. Ammunition carried is the total; Main guns' "Rounds stowed"
stays per gun, as today.

**Relations, not fields.** Predecessor/successor, named variants and derivatives with their own
cards, opponents and allied equivalents stay as relations (Related panel). The guide text in
sections 1, 8 and 11 says so, e.g. "Link predecessors and successors with Successor of."

## 6. New units

| Unit key | Label | Quantity | Imperial pair |
|---|---|---|---|
| `N_m` | N·m | torque | `lb_ft` (lb·ft) |
| `L_100km` | L/100 km | fuel_consumption | `gal_us_100mi` (US gal/100 mi) |
| `pct` | % | percent | itself |
| `s` | s | time | itself |
| `h` | h | time | itself |

Stored in SI like the rest (seconds for time; L/100 km and % stored as entered, like degrees).

## 7. Guide text in empty notes boxes

- A rich-text field may carry `placeholder` in its config. While the box is empty, the editor
  shows it in grey (Tiptap `Placeholder` from `@tiptap/extensions`, added as a direct dependency
  pinned to 3.35.1). It disappears on the first keystroke and isn't saved.
- The placeholder is the section's bullets from Appendix A, one per line.

## 8. Empty sections start collapsed

On a card, a section the owner hasn't opened or closed on this type before starts collapsed when
none of its fields has a value, and open otherwise. Once the owner toggles a section, the existing
remembered state wins, as today.

## 9. Upgrading an existing library

At start, after `installBuiltins`, an upgrade step runs once, recorded by a marker in settings
(*my call*: a marker, not "Tank links none of the old sections", so re-adding a section later
can't re-run it). In one transaction:

1. Tank's links to the six shared sections and the four old tank sections are removed. Aircraft
   and the other types keep their links to the shared ones.
2. Tank is linked to the twelve new sections in order. The owner's own sections on Tank stay
   linked, after the twelve, in their current order.
3. For each built-in field that moved (same key), the owner's renamed label and hidden flag are
   carried over to the new section's field.
4. Fields the owner added to any section Tank used to show are copied into the new section that
   matches (old Firepower → 5, Defense → 4, Mobility → 3, Crew and dimensions → 2, Identity,
   Origin, Service and History → 1, Track record → 7, Assessment → 11), with the same key, so their
   values show. For the shared sections, the original stays where it is for the other types.
   If an owner field duplicates a new built-in one (say their own "Radio"), both show and the
   owner tidies up; values are never merged (*my call*).
5. The four old tank-only sections, now unused, are soft-deleted.
6. Every Tank card is re-indexed.

A Tank card's values aren't rewritten: the keys didn't change.

Afterwards, Tank's type editor doesn't offer the six shared sections back ("Add a shared
section back…" lists none for Tank), since they'd give the same fields two homes. A field the
owner later adds to a shared section from the Aircraft editor doesn't appear on Tank (*my call*).

**Comparisons** (*my call*): comparing Tank with Aircraft still lines up fields with the same key
(nations, number built, service entry, operators, rating…) in one row, under the first card's
section. A followed Main guns block keeps showing only the Gun card's own sections, as today.

Custom types the owner copied from Tank before this change keep their copies unchanged. A copy
made after it copies the twelve new sections.

## 10. Left to the builder

- The exact wording of each section's guide text, within Appendix A's bullets.
- Where the upgrade step lives (an install step or a numbered migration), as long as it runs once,
  after the built-ins are in place, inside one transaction.
- Unit labels and conversion factors for the new units.

## Appendix A — the owner's outline (guide text source)

1. Identity and history: official designation, nicknames, prototype and pilot names (T24 → M24);
   role and doctrine (light, medium, heavy, MBT, tank destroyer, recon, infantry support); origin
   (the requirement, competing designs, cancelled predecessors, design team and manufacturers);
   production (total built, years, factories, unit cost, production blocks and changes); replaced
   what, and replaced by what.
2. Basic specs: crew size and positions; weight (combat and empty), length (with and without gun),
   width, height, ground clearance; ground pressure.
3. Mobility: engine (type, fuel, horsepower net and gross, torque); transmission and steering
   (type, number of gears, how it turns); power-to-weight ratio; speed (road and off-road); range
   (road and off-road, fuel capacity, fuel consumption); suspension and tracks (type, track width,
   road wheels); obstacle crossing (gradient, side slope, trench, vertical step, fording depth with
   and without a snorkel); turning radius, pivot-steer, swim or airlift; reliability and
   maintenance (common failures, ease of repair, engine-change time).
4. Armor: thickness at each location (hull front, sides, rear, roof, floor, turret front, sides,
   rear); slope angle and effective thickness; material and construction (RHA, cast, welded or
   riveted, spaced, composite, ERA, appliqué); weak points (mantlet edges, driver's hatch, turret
   ring, engine deck, ammo racks); protection against specific threats (small arms, autocannon,
   tank guns, ATGMs, RPGs, mines, artillery, air attack); NBC protection and fire suppression.
5. Firepower: main gun (caliber, L/xx, smoothbore or rifled, manufacturer, muzzle velocity);
   ammunition (every type and capacity); penetration tables (by round, range and angle, with the
   test standard); rate of fire and reload (manual or autoloader); elevation, depression, traverse
   speed, stabilization; fire control (sights, rangefinder, ballistic computer, thermal and night
   vision); secondary weapons (coaxial, hull, AA, smoke dischargers); accuracy, first-round hit
   probability and real-world gun handling.
6. Crew and ergonomics: interior space, hatch layout, visibility (periscopes, cupola); radio and
   communication; ammunition stowage (wet or dry, location, how likely it is to explode); escape
   routes, fatigue and heat, crew opinions.
7. Combat record: wars and battles, and who it faced; kill and loss figures (note which sources
   conflict); famous actions, failures and tactical lessons; crew and commander assessments, period
   and modern historian verdicts.
8. Variants and derivatives: prototypes, experimental versions and sub-models (A1, A2…);
   specialized versions (recovery, bridge-layer, engineer, flamethrower, command, AA); chassis
   derivatives (SPGs, howitzers, AA guns, carriers); field modifications, kits and upgrade packages.
9. Operators and exports: every user country, quantity, years and source of acquisition
   (purchase, aid, capture, surplus); second-hand transfers and notable service histories;
   retirement dates and the replacement vehicle.
10. Modernizations and conversions: new engines, guns, fire control, armor kits, ERA and ATGMs;
    who did the work, how many were converted, changes in weight and performance; conversions to
    other roles (fixed bunkers, coastal guns).
11. Comparison and assessment: contemporary opponents and allied equivalents, predecessors and
    successors; strengths and weaknesses; where it fit its doctrine and where it was misused.
12. Legacy and preservation: surviving vehicles and museums, running examples; model kits, games
    and film appearances; influence on later designs.
