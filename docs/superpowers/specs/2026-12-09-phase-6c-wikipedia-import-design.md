# Phase 6, Round C — Wikipedia and Wikidata import — Design

Date: 2026-12-09
Status: approved by the owner 2026-12-09
Parent design: `2026-12-02-armory-codex-design.md` (§2 "network is used only for the optional
Wikipedia/Wikidata import", §5 `FieldValue.imported`)

Phase 6 rounds: A comparison, units, theme (done) · B custom types, fields, choice lists (done) ·
**C Wikipedia/Wikidata import** · D backup archive, Trash, relocation, packaging, Phase 5 minors.

## 1. Intent

Filling a card by hand means reading a Wikipedia article and typing dozens of figures. The owner
wants the app to do the reading: find the article, pull out the figures and links it can, and let
the owner tick what goes onto the card. This works both for a **new card** and for **filling gaps
in an existing one**. Every imported value says where it came from, and nothing the owner typed is
ever overwritten without them choosing it.

How the owner shaped this round: they confirmed the findings (2026-12-09: "all good") and left the
use, the depth of reading and the approach to the builder ("your pick"). Everything below that is
not quoted as theirs is the builder's call, listed in §12 for the owner to override.

## 2. Goals, non-goals, anti-goals

**Goals**
- Import from an English Wikipedia article and its Wikidata item into a new or existing card of a
  type whose fields match (Tank, Aircraft, Gun, Engine, Conflict, and owner types copied from them,
  which share field keys).
- Read both Wikidata (structured, sparse) and the article's spec box (rich, written by hand), and
  offer several candidates where the article gives several ("68.5 t early turret / 69.8 t
  production turret").
- One review screen before anything is saved. Empty fields come ticked, values that differ from the
  card come unticked, and identical values are left alone.
- Choice values matched to the owner's lists, aliases included (Round B). Guns, engines and
  conflicts linked to existing cards, or offered as new cards.
- Pictures from Wikimedia Commons with their caption, author credit and licence filled in.
- Imported values are marked `imported` and cite the article (or the Wikidata item) as a source.
- Re-importing later shows only what changed.

**Non-goals (this round)**
- Other Wikipedia languages; other websites.
- Importing many cards at once, or keeping cards in sync automatically.
- Article prose (history text). Wikipedia text is CC BY-SA and long; the owner writes their own.
- Armor zones. The spec box gives armor as free text ("25–185 mm", "Hull front 45 mm /60°") that
  can't be mapped to zones reliably. It is shown under "Also in the article" for the owner to type.
- Penetration tables, ammunition rows and operators. These are absent or too irregular in spec boxes.
- Editing Wikipedia, or sending anything other than reads.

**Anti-goals** (failure even if it technically works)
- Overwriting a value the owner typed without them ticking it.
- A half-applied import: some values saved and others lost after an error.
- The app going online without the owner asking (no background checks, no prefetch).
- A value whose origin can't be seen afterwards.
- Tests that need the network.
- Hammering Wikimedia: one import makes a handful of requests, one at a time.

## 3. Constraints

- Offline everywhere else. Network access goes only through one Rust command that accepts HTTPS
  URLs on four hosts: `en.wikipedia.org`, `www.wikidata.org`, `commons.wikimedia.org` and
  `upload.wikimedia.org`. Anything else is refused before a request is made.
- Wikimedia's API rules: a descriptive User-Agent, requests made one at a time, `maxlag` honoured.
  The app identifies itself as `ArmoryCodex/<version> (personal desktop app;
  https://github.com/Freezblue1/ArmaVault)`.
- Core stays free of Tauri. A `WebFetcher` interface lives in core (like `MediaStore`), with a Tauri
  implementation and a fixture implementation for tests.
- Values are stored in SI as today (parent §5), converted through the existing units module.
- No schema migration is needed. `FieldValue.imported`, sources, citations, choice items, cards and
  media rows all exist already.
- License: Wikipedia text is CC BY-SA 4.0, Wikidata CC0, Commons files have their own licences.
  The spec-box figures copied are facts; pictures carry their licence and credit into the gallery.
  Saved test fixtures of articles go in the repo with an attribution note.

## 4. Approaches

1. **Read the article's source text (chosen, builder's pick).** The spec box in source form stores
   numbers with units in templates (`{{convert|69.8|t}}`, Aircraft specs `| max speed kmh = 530`),
   so values come out clean, with little guessing. Fetching is a small Rust command limited to the
   four hosts with a proper User-Agent. Parsing and mapping are plain TypeScript in core, tested
   offline against saved copies of real articles.
2. **Read the rendered page.** Works for any layout, but numbers come mixed with conversions and
   footnote marks ("69.8 tonnes (68.7 long tons; 76.9 short tons)[2]"). More guessing, and HTML
   parsing doesn't fit core's node test setup.
3. **Fetch from the webview, with no Rust.** Least code, but the app can't set a User-Agent as
   Wikimedia asks, and the webview gets general network access instead of four hosts.

Also considered: Wikidata only. Nothing is guessed, but specs are mostly missing (Tiger II's item
has maker, country, dates, mass, width, height, number built, engine, gun, wars). The builder
chose to read the spec box too, with every value going through review.

## 5. Where the import starts

- **Card page**: the card menu gets **Import from Wikipedia…**. If the card already cites a
  Wikipedia article (§9.1), it opens that article directly, with a "Different article…" link.
  Otherwise it opens the article search, prefilled with the card's name.
- **New card**: the New card dialog gets **From Wikipedia…** beside Create. Pick the type and type
  a name, then choose the article. The review screen then shows everything found, all ticked (the
  card is empty), with the card's name prefilled from the article title and editable. Applying
  creates the card and its values together.
- If a card already cites the chosen article: "Tiger II is already in your library. [Open it]
  [Import into it]". No duplicate card is made silently.
- Only types with at least one matching field offer the import (§7). A blank owner type with only
  common sections still gets maker, country and dates.

## 6. Finding the article

```
Import from Wikipedia                                              [×]
[ Tiger II                                    ]  [Search]
  ▣ Tiger II — German heavy tank of World War II
  ▣ Tiger I — German heavy tank of World War II
  ▣ Tiger II (disambiguation)
Or paste a link: https://en.wikipedia.org/wiki/…
```

- Search uses the MediaWiki search API (10 results), each with its short description and a small
  thumbnail. Pasting an `en.wikipedia.org/wiki/…` link skips the search.
- Redirects are followed: "King Tiger" lands on "Tiger II". A disambiguation page is shown as a
  result but picking it says "This is a list of articles; pick one of them" and lists its links.
- While loading: "Reading Tiger II…" with a Cancel button. Errors are plain:
  - offline or timeout: "Couldn't reach Wikipedia. Check your connection and try again." [Try again]
  - article missing: "No article called “…”."
  - neither a spec box nor a Wikidata item: "Nothing to import from this article."

## 7. What is read

### 7.1 Requests (one import)

1. The article's source text, page properties (`wikibase_item`) and revision id: one
   `action=query` request with `redirects=1`.
2. The Wikidata item: `Special:EntityData/<Q>.json`.
3. Labels and English article titles of the items it points to (makers, countries, engines, guns,
   wars, designers): one `wbgetentities` request for up to 50 ids.
4. Picture details (§10): one `action=query&prop=imageinfo` request on Commons for the candidate
   files. Files are downloaded only when Apply runs, and only the ticked ones.

### 7.2 Reading the spec box

A small template parser in core turns the source text into named parameters. It handles:
- nested templates and `[[link|text]]` (the link target is kept, for matching cards);
- `<ref>…</ref>`, `<!-- comments -->`, `&nbsp;` and `{{efn}}`/`{{sfn}}` dropped;
- `{{convert}}`/`{{cvt}}`: value and unit, ranges (`25|–|185|mm`, `15|-|20|km/h`) as ranges;
- lists (`plainlist`, `indented plainlist`, `bulleted list`, `* ` bullets, `<br />`): each entry
  is a separate candidate, keeping its trailing text as a **note** ("early turret", "Road:",
  "with gun forward");
- plain numbers with units ("45 mm", "76.2 mm (3.00 in)", "2 × 7.62 mm") and leading counts
  ("2 ×", "1×").

Templates read: `Infobox weapon` (vehicles and guns), `Infobox aircraft` / `Infobox aircraft type`,
`Aircraft specs`, `Infobox aircraft engine` with `Pistonspecs`/`Jetspecs`, and `Infobox military
conflict`. Other templates are ignored.

### 7.3 Mapping to fields

Mappings are keyed by **field key**, not type, so they apply to any type that has the field. Owner
types copied from built-ins keep the keys (Round B §6.2). A mapping whose field the card's type
lacks is skipped. The builder writes the full table in code; the core of it:

| Field (key) | Spec box | Wikidata |
|---|---|---|
| nations | origin, national origin | P495 country of origin |
| manufacturers | manufacturer | P176 |
| designers | designer | P287 |
| first_prototype | first flight | P606 first flight |
| service_entry / retirement | service "1944–1945", introduction, retired | P729 / P730 |
| number_built | number, number built (first figure) | P1092 (several → candidates) |
| combat_weight (tank) | weight | P2067 mass |
| length_hull / length_gun | length: a note with "gun" → with gun, else hull | P2043 → hull |
| length, wingspan, height, width, wing_area | Aircraft specs `length m`, `span m`, `height m`, `wing area sqm`; Infobox weapon length/width/height | P2043, P2049, P2048 |
| empty_weight, loaded_weight, mtow | `empty weight kg`, `gross weight kg`, `max takeoff weight kg` | — |
| crew | crew (first integer) | — |
| speed_road / speed_offroad | speed: notes "road"/"maximum" vs "cross country"/"off-road" | — |
| range_road / range_offroad | vehicle_range, same notes | — |
| max_speed, max_speed_alt | `max speed kmh`; `max speed note` "at N m" → altitude | — |
| range, ferry_range, ceiling, climb_rate | `range km`, `ferry range km`, `ceiling m`, `climb rate ms` | — |
| suspension, transmission | suspension (choice), transmission (text) | — |
| engines (rows) | engine (link) + engine_power; `eng1 name`/`eng1 number`/`eng1 kw`/`eng1 hp`/`eng1 kn` | P516 powered by |
| main_guns (rows) | primary_armament (links, "N ×") | P520 armament (first) |
| secondary_weapons (rows) | secondary_armament | P520 (rest) |
| guns (rows, aircraft) | guns | P520 |
| engagements (rows) | wars (links) | P607 conflict |
| caliber, barrel_length, barrel_calibers, rate_of_fire | caliber, part_length "(71 calibres)", rate | — |

- Imperial spec-box variants (`length ft`, `max speed mph`, `max speed kn`, `prime units? = imp`)
  are converted to SI. A unit the units module doesn't know means the value isn't offered and is
  shown under "Also in the article".
- When both sources give a field, both are candidates. The default pick is the spec box for specs
  and dimensions, and Wikidata for countries, makers, designers and dates (structured), shown with
  a source tag so the owner can switch.
- Fuzzy dates: Wikidata precision 9 → year, 10 → month, 11 → day. Spec-box text "29 May 1935",
  "February 1937" and "1944" is read as day, month or year. "c." makes it approximate.
- Spec-box parameters that are present but not mapped (armour, unit_cost, fuel_capacity…) are
  listed read-only under **Also in the article**, cleaned of markup, so nothing found is hidden.

## 8. The review screen

```
Import from “Tiger II”  ·  en.wikipedia.org · Wikidata Q151950        [Cancel] [Apply 11]
Name  [Tiger II            ]   (new card only)
                         On the card       Found
Origin
  [x] Nations            —                 Germany                  Wikidata
  [x] Manufacturers      —                 Henschel, Krupp          spec box  + “Krupp” is new
Service
  [x] Service entry      —                 1944                     Wikidata
  [ ] Number built       489               [492 ▾]                  spec box  ← differs
Mobility
  [x] Combat weight      —                 [69.8 t production turret ▾]  spec box
  [x] Top speed (road)   —                 41.5 km/h                spec box
Offense
  [x] Main guns          —                 8.8 cm KwK 43 → your card “8.8 cm KwK 43”
  [ ] Secondary weapons  —                 2 × MG 34 → new Gun card
4 values already match ▸                     Also in the article (6) ▸
Pictures   [x] ▣  [ ] ▣  [ ] ▣  [ ] ▣        (author and licence filled in)
```

- Rows follow the type's sections and order, and show values in the owner's units (Round A).
- **Defaults:** empty field → ticked. Differs from the card → unticked, with the current value
  beside it. Identical → not listed, but counted under "N values already match".
- **Several candidates:** a dropdown lists each with its note and source ("68.5 t · early turret ·
  spec box"). The first is the default per §7.3, and for spec-box lists the last entry, which in
  practice is the final production figure, is the builder's call (§12).
- **Choice values:** matched by label or alias, case- and accent-insensitive. An unmatched value
  shows "+ “Krupp” is new" and is created on Apply if the list allows new items while typing. On a
  closed list the value isn't offered and goes under "Also in the article".
- **Links (tables of guns, engines, conflicts):**
  - A row matches an existing card of the target type by name, alternate names or a card that
    already cites the same article (the link target), case- and accent-insensitive.
  - No match: "→ new Gun card" is offered, **unticked by default**. Ticking it creates a card with
    just the name, citing that article, so it can be imported into later. The import does not follow
    links recursively.
  - Tables that already have rows: only rows whose linked card isn't already in the table are
    offered, and they're added at the end. Existing rows are never changed.
- Tables of several conflicts list one tickable line per conflict ("World War II", "Korean War",
  …); for T-34 that is 23 lines, collapsed under "23 conflicts ▸".
- **Apply N** counts ticked values (pictures counted separately). Cancel discards everything; nothing
  has been written.

## 9. Applying

### 9.1 Sources and markers

- One **source** per article: kind `website`, title "<Article title> — Wikipedia", URL of the
  article, publisher "Wikipedia", accessed date. Plus one for the Wikidata item if any Wikidata value
  is applied: "<Label> (<Q-id>) — Wikidata". Both are found again by URL on later imports and
  reused, never duplicated.
- Every applied value gets `imported: { from: 'wikipedia' | 'wikidata', ref, at }`. `ref` is the
  article title plus revision id, or the Q-id; `at` is the ISO time. It also gets a citation to that
  source. Values inside table rows get the same, per cell. Other citations on a value being replaced
  are dropped with it (the value they cited is gone).
- A small "W" marker beside an imported value on the card page shows the source and date on hover.
  It disappears as soon as the owner edits the value: `imported` is cleared on edit, the citation
  stays. (This changes Phase 5 §7, where an edit kept `imported`: until now nothing set it, and a
  value the owner has changed is no longer what Wikipedia said.)

### 9.2 One transaction

Card values, new choice items, new linked cards and sources are written in **one transaction**, then
the card is re-indexed. If anything fails, nothing is saved and the review screen stays open with
the error.

Pictures come after the transaction, one at a time through the existing gallery import (Phase 5),
each with its own progress. A failed picture is reported ("1 picture couldn't be downloaded
[Retry]") without touching the values already applied.

A toast confirms: "Imported 11 values and 1 picture from Tiger II."

## 10. Pictures

- Candidates: the spec box `image`, the Wikidata P18 image, and up to 10 more `[[File:…]]` images
  from the article, in article order, without duplicates. Only files hosted on **Commons** are
  offered: non-free files that live only on Wikipedia are skipped, since they're fair-use there and
  not licensed for reuse.
- Shown as thumbnails with their licence. The spec-box image comes ticked if the card has no
  pictures yet, and nothing else is ticked.
- Downloaded at most 2560 px wide (Commons' scaled copy), so a library doesn't fill with 50 MB scans.
- Gallery fields filled in: caption (the article's caption, else the Commons description), credit
  (Artist, markup stripped, plus "via Wikimedia Commons"), licence (`LicenseShortName`), licence link
  (`LicenseUrl`), date (`DateTimeOriginal` read as a fuzzy date when clean), and source (the article
  source of §9.1).
- The existing duplicate check applies ("Already in this gallery").

## 11. Network, errors and tests

### 11.1 Rust

- Command `web_get(url) -> { status, contentType, bytes }`:
  - HTTPS only, host must be one of the four in §3 (checked after redirects too);
  - 20 s timeout; responses capped at 25 MB (pictures use the 2560 px copy);
  - User-Agent per §3; on HTTP 429 or a `maxlag` error, it waits the `Retry-After` time once and
    retries.
- HTTP client: `reqwest` with rustls (blocking inside Tauri's async command pool), so there's no
  OpenSSL dependency.
- **Fixture mode for E2E:** a debug-only environment variable `ARMORY_WEB_FIXTURES=<dir>` makes
  `web_get` answer from files in that folder (keyed by a hash of the URL) and refuse anything else.
  Release builds ignore it.

### 11.2 Core interface

```ts
export interface WebFetcher {
  getJson<T>(url: string): Promise<T>;
  getText(url: string): Promise<string>;
  getBytes(url: string): Promise<Uint8Array>;
}
```

`WikiImporter` (core) uses it: `search`, `read(article) → ImportPlan`, `apply(cardId | newCard,
plan, ticks) → result`. `ImportPlan` holds the candidate values per field, choice and link
matches, also-in-the-article lines and picture candidates. It's computed fully before the screen
opens, so the review screen is pure UI.

### 11.3 Tests

- **Fixtures:** saved API responses for Tiger II, T-34, Bf 109, 8.8 cm KwK 43, an aircraft engine
  (Daimler-Benz DB 605), a conflict (Battle of Kursk), a disambiguation page and an article
  without a spec box. They live in `tests/fixtures/wiki/` with a README giving the source,
  revision id and licence, and are served through a fixture `WebFetcher`.
- Parser unit tests: convert ranges, lists with notes, nested templates, refs and comments,
  imperial variants, counts ("2 ×").
- Mapping tests per fixture with the values from these articles, e.g. Tiger II: combat weight
  candidates 68.5 t / 69.8 t, length hull 7.38 m and with gun 10.29 m, road speed 41.5 km/h,
  service entry 1944 (Wikidata), number built 492 (spec box) vs 493/489 (Wikidata). Bf 109: max
  speed 530 km/h, wingspan 9.925 m, ceiling 12 000 m.
- Apply tests: defaults (empty ticked, differs unticked, same hidden), one transaction (a forced
  failure leaves the card unchanged), sources reused on re-import, aliases matched, closed lists
  respected, new linked cards only when ticked, rows appended without duplicates, `imported`
  cleared on edit.
- UI tests with the fixture fetcher: card import, new card from Wikipedia, error states.
- E2E (real app, fixture mode): new Tiger II card from Wikipedia with a picture, then re-import
  showing "already match".
- Rust: host allowlist and fixture-mode lookup.

## 12. Builder's calls (owner may override)

- Both entry points (card page and New card), and the review screen design of §8.
- Read the spec box as well as Wikidata, with review (owner: "your pick").
- English Wikipedia only.
- Defaults: spec box for specs, Wikidata for countries, makers, designers and dates. For spec-box
  lists the last entry is preselected (Tiger II: 69.8 t production turret).
- New linked cards (guns, engines, conflicts) are offered unticked. No recursive import.
- Armor zones, article prose, ammunition and operators aren't imported. Unmapped figures are shown
  read-only.
- Pictures: Commons only, 2560 px, the lead image preselected when the gallery is empty.
- The "W" marker, cleared when the owner edits the value. The citation stays.
- The User-Agent names the public repo URL, as Wikimedia asks for a contact.
- No undo beyond the review screen: the values carry `imported` and a citation, and Phase 1's
  automatic snapshots cover disasters.

## 13. Left to the builder

- The full mapping table in code, beyond §7.3's core, for the gun, engine and conflict
  templates, matched to the fields those types have.
- Exact parser structure, and how notes are trimmed ("Road:", trailing ")").
- Thumbnail sizes and layout of the search and review screens within the app's existing styles.
- Fixture file naming and the URL hash used in fixture mode.
