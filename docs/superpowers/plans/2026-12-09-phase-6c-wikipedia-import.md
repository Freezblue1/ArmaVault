# Phase 6 Round C — Wikipedia and Wikidata import — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Import figures, links and pictures from an English Wikipedia article and its Wikidata item into a new or existing card, through one review screen.

**Architecture:** A Rust command `web_get` is the only way online: four hosts, a proper User-Agent, and a fixture mode for E2E. Core gets a `WebFetcher` interface, a `WikiClient` that builds deterministic API URLs, a wikitext template parser, a field mapper that turns spec-box parameters and Wikidata claims into candidate values, and a `WikiImporter` with `read` (an `ImportPlan` against a card) and `apply` (one transaction, then pictures). The UI adds an article search dialog, a review screen and a "W" marker.

**Tech Stack:** Tauri 2 (Rust, `reqwest` blocking + rustls), React 19, TypeScript strict, TanStack Query, Vitest (node + jsdom), Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-09-phase-6c-wikipedia-import-design.md`

## Global Constraints

- The only network path is `web_get`. It accepts HTTPS on `en.wikipedia.org`, `www.wikidata.org`, `commons.wikimedia.org` and `upload.wikimedia.org` only, re-checked after redirects. It has a 20 s timeout, caps responses at 25 MB, and on HTTP 429 or `maxlag` waits `Retry-After` once and retries.
- User-Agent: `ArmoryCodex/<version> (personal desktop app; https://github.com/Freezblue1/ArmaVault)`. `<version>` is the Cargo package version.
- Requests are made one at a time, and only when the owner starts an import. No prefetch.
- Core never imports `@tauri-apps/*`, `react`, `src/ui` or `src/platform` (ESLint enforces this).
- Values are stored in SI through `toSI` (`src/core/units/units.ts`). An unknown unit means the value isn't offered.
- No migration. Use the existing `FieldValue.imported`, `Citation`, sources (kind `website`), choice items, cards and media.
- Copy as written in the spec, curly apostrophes as in the rest of the app:
  - "Couldn’t reach Wikipedia. Check your connection and try again."
  - "No article called “…”."
  - "Nothing to import from this article."
  - "This is a list of articles; pick one of them"
  - "<Name> is already in your library." with [Open it] and [Import into it]
  - "N values already match"
  - "Also in the article"
  - "Imported N values and M pictures from <Article>." (singular "1 value", "1 picture"; the pictures part is omitted when 0)
  - "1 picture couldn’t be downloaded" with [Retry]
- Source titles: "<Article title> — Wikipedia" (publisher "Wikipedia") and "<Label> (<Q-id>) — Wikidata" (publisher "Wikidata"). Both are kind `website` with url and accessed date, found again by URL.
- `imported.ref`: Wikipedia → `"<Article title>@<revid>"`, Wikidata → `"<Q-id>"`.
- Picture download width: 2560 px (Commons `iiurlwidth=2560`). Commons-hosted files only. At most 12 candidates: the spec-box image, P18, then up to 10 article images in order.
- Tests never touch the network. Fixtures live in `tests/fixtures/wiki/`, with `index.json` mapping URL → file and a `README.md` giving source, revision ids and licence (CC BY-SA 4.0 for Wikipedia text, CC0 for Wikidata).

## Review Focus

1. **Re-importing after the owner edited an imported value:** it must come back as "differs", unticked, and never overwrite. Pinned in Task 5.
2. **Units the spec box writes that the app spells differently** ("PS", "tonnes", "ftin", "km/h", "kn", "sqm"): they must convert or be left out, never be stored wrong. Pinned in Task 3.
3. **Redirected or renamed articles** ("King Tiger" → "Tiger II"; a card named differently from the article): the duplicate check and re-import must go by the resolved article URL, not the card name. Pinned in Task 6.
4. **Choice labels that differ only in case or accents, or match an alias** ("henschel & son" vs "Henschel & Son"): they must match the existing item, not create a near-duplicate. Pinned in Task 5.
5. **The same figure from both sources, or repeated in a list** (Wikidata number built 493 and 489, spec box 492; two identical values): duplicates are collapsed in the dropdown, and the default follows the per-field rule. Pinned in Task 4.

---

### Task 1: Network command, `WebFetcher`, fixture fetcher

**Files:**
- Create: `src-tauri/src/web.rs`
- Modify: `src-tauri/Cargo.toml` (add `reqwest = { version = "0.12", default-features = false, features = ["blocking", "rustls-tls"] }`)
- Modify: `src-tauri/src/lib.rs` (register `web::web_get`)
- Create: `src/core/web/fetcher.ts`
- Create: `src/platform/tauri/tauri-web.ts`
- Create: `src/platform/node/fixture-web.ts`
- Modify: `src/core/bootstrap.ts` (`Platform.web?: WebFetcher`, passed to `createRepositories`)
- Modify: `src/platform/tauri/platform.ts` (`web: new TauriWebFetcher()`)
- Modify: `src/core/repo/index.ts` (`opts.web?: WebFetcher`, default `NO_WEB`)
- Modify: `tests/helpers/test-db.ts` (`makeTestRepos({ web })`, default `new FixtureWebFetcher('tests/fixtures/wiki')`)
- Test: `src-tauri/src/web.rs` (`#[cfg(test)]`), `tests/unit/web/fixture-web.test.ts`

**Interfaces:**
- Produces (core):
  ```ts
  export interface WebFetcher { getJson<T>(url: string): Promise<T>; getText(url: string): Promise<string>; getBytes(url: string): Promise<Uint8Array> }
  export class WebError extends Error { constructor(readonly kind: 'offline' | 'not_found' | 'refused' | 'too_large' | 'http', message: string) }
  export const NO_WEB: WebFetcher; // every call rejects with WebError('offline', …)
  ```
- Produces (Rust): `#[tauri::command] web_get(url: String) -> Result<tauri::ipc::Response, String>`. The body is raw bytes. Errors are strings prefixed `offline:`, `refused:`, `too_large:`, `not_found:`, or `http <code>:`, which `TauriWebFetcher` maps to `WebError.kind`.
- Fixture mode: when `cfg!(debug_assertions)` and `ARMORY_WEB_FIXTURES` names a folder, `web_get` reads `<dir>/index.json` (`{ "<url>": "<file>" }`) and returns that file. A URL missing from the index is `offline:`. Release builds ignore the variable.
- Produces (node): `FixtureWebFetcher(dir: string)` with the same index format. A missing URL rejects with `WebError('offline', 'not in fixtures: <url>')`.

- [ ] **Step 1: Write the failing Rust tests** in `web.rs`:
  - `allowed("https://en.wikipedia.org/w/api.php?x")` is true;
  - `allowed("http://en.wikipedia.org/…")` is false (not HTTPS);
  - `allowed("https://evil.example/…")` is false, and so is `"https://en.wikipedia.org.evil.example/"`;
  - `fixture_lookup(dir, url)` returns the mapped file's bytes and `Err("offline: …")` for an unknown URL.
- [ ] **Step 2: Run** `cargo test --manifest-path src-tauri/Cargo.toml web` → FAIL (functions missing).
- [ ] **Step 3: Implement** `allowed(url: &str) -> bool` (parse with `reqwest::Url`, exact host match on the four hosts), `fixture_lookup(dir: &Path, url: &str) -> Result<Vec<u8>, String>`, and `web_get`. The blocking client is built once (`OnceLock`) with the User-Agent and a redirect policy that refuses hosts failing `allowed`. Run on `tauri::async_runtime::spawn_blocking`.
- [ ] **Step 4: Run** the cargo tests → PASS.
- [ ] **Step 5: Write the failing TS test** `fixture-web.test.ts`: with a temp folder holding `index.json` `{ "https://en.wikipedia.org/a": "a.json" }` and `a.json` = `{"ok":1}`, `getJson` returns `{ ok: 1 }`, `getText` returns the text, and `getJson('https://en.wikipedia.org/b')` rejects with `kind === 'offline'`.
- [ ] **Step 6: Run** `npx vitest run tests/unit/web/fixture-web.test.ts` → FAIL. Implement `fetcher.ts`, `fixture-web.ts`, `tauri-web.ts` (invoke `web_get`; decode text as UTF-8; `JSON.parse` for JSON) and the wiring. Run again → PASS. Then `npx tsc --noEmit` and `npx eslint src tests` are clean.
- [ ] **Step 7: Commit** `feat(web): web_get command limited to Wikimedia hosts, WebFetcher and fixtures`.

### Task 2: `WikiClient` and recorded fixtures

**Files:**
- Create: `src/core/wiki/client.ts`
- Create: `scripts/record-wiki-fixtures.ts` (run with `npx tsx`; uses `fetch` with the same User-Agent; writes files and `index.json`)
- Create: `tests/fixtures/wiki/` (recorded files, `index.json`, `README.md`)
- Test: `tests/unit/wiki/client.test.ts`

**Interfaces:**
- Consumes: `WebFetcher`, `WebError` (Task 1).
- Produces:
  ```ts
  export type SearchHit = { title: string; description: string; thumb: string | null };
  export type Article = { title: string; revid: number; url: string; wikitext: string; qid: string | null; disambiguation: boolean; links: string[] };
  export type Entity = { id: string; label: string; claims: Record<string, WikidataClaim[]> };
  export type WikidataClaim = { value: unknown; rank: 'preferred' | 'normal' | 'deprecated' };
  export type ImageInfo = { file: string; url: string; width: number; height: number; shared: boolean; license: string; licenseUrl: string; artist: string; description: string; dateOriginal: string };
  export class WikiClient {
    constructor(web: WebFetcher);
    search(q: string): Promise<SearchHit[]>;                 // list=search, 10 hits, + description and pageimages thumb
    article(titleOrUrl: string): Promise<Article | null>;    // null when missing; follows redirects; accepts en.wikipedia.org/wiki/… links
    entity(qid: string): Promise<Entity>;
    labels(ids: string[]): Promise<Map<string, { label: string; enwiki: string | null }>>; // ≤ 50 per request, chunked
    images(files: string[]): Promise<ImageInfo[]>;          // Commons imageinfo, iiurlwidth=2560, extmetadata
  }
  export function articleUrl(title: string): string;         // https://en.wikipedia.org/wiki/Tiger_II
  ```
- URLs are built with parameters in a fixed alphabetical order, so fixture keys are stable. API URLs carry `maxlag=5`. `article()` uses one `action=query&prop=revisions|pageprops|links` request with `redirects=1` and `formatversion=2`. `disambiguation` is true when pageprops has `disambiguation`.

- [ ] **Step 1: Write `scripts/record-wiki-fixtures.ts`** that runs `WikiClient` over a recording fetcher for:
  - searches: "Tiger II" and "King Tiger";
  - articles: "Tiger II", "King Tiger" (redirect), "T-34", "Messerschmitt Bf 109", "8.8 cm KwK 43", "Daimler-Benz DB 605", "Battle of Kursk", "Tiger (disambiguation)", "Zimmerit" (no spec box);
  - their entities and labels;
  - Commons image info for the Tiger II and Bf 109 candidate files;
  - the 2560 px bytes of the Tiger II spec-box image only.

  Run it once (this is the only network use in the plan) and commit the output with `README.md` listing each article's revid and licence.
- [ ] **Step 2: Write the failing tests** in `client.test.ts` (fixture fetcher):
  - `article('King Tiger')` returns `title 'Tiger II'`, `qid 'Q151950'` and `url 'https://en.wikipedia.org/wiki/Tiger_II'`, and its wikitext contains `'{{Infobox weapon'`;
  - `article('https://en.wikipedia.org/wiki/Tiger_II')` returns the same title;
  - `article('Tiger (disambiguation)')` has `disambiguation: true` and non-empty `links`;
  - `article('No such article xyz')` is `null` (record that miss too);
  - `search('Tiger II')[0].title` is `'Tiger II'`, with a non-empty description;
  - `entity('Q151950').claims.P729[0].value` has `time '+1944-01-01T00:00:00Z'` and precision 9;
  - `labels(['Q7318']).get('Q7318').label` is `'Nazi Germany'`;
  - `images([...])` marks a local (non-Commons) file `shared: false`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/wiki/client.test.ts` → FAIL. Implement `client.ts`. Run → PASS.
- [ ] **Step 4: Commit** `feat(wiki): Wikipedia, Wikidata and Commons client with recorded fixtures`.

### Task 3: Wikitext parser and value reading

**Files:**
- Create: `src/core/wiki/wikitext.ts`
- Test: `tests/unit/wiki/wikitext.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Template = { name: string; params: Map<string, string> };      // names lower-cased, spaces normalised; positional params keyed '1','2',…
  export function findTemplates(wikitext: string, names: string[]): Template[]; // top-level and nested, case-insensitive
  export function stripMarkup(text: string): string;  // refs, comments, efn/sfn, &nbsp;, ''italics'', [[a|b]] → b, templates → their text
  export type Read = { value: number | { min?: number; max?: number } | string; unit: string | null; count?: number; note: string; links: string[] };
  export function readEntries(param: string): Read[];  // one Read per list entry (plainlist, indented plainlist, bulleted list, '* ', <br />, '::::' lines)
  export const UNIT_ALIASES: Record<string, string>; // wiki unit → UNITS key
  ```
- `UNIT_ALIASES` at least: `t, tonne, tonnes → t`; `kg → kg`; `lb → lb`; `m, mm, km, ft, in → same`; `ftin → ft` (read as metres in convert's first argument); `km/h → km_h`; `mph → mph`; `kn, kt → kn`; `m/s → m_s`; `PS → hp_metric`; `hp, bhp → hp_mech`; `kW → kW`; `kN → kN`; `lbf → lbf`; `L → L`; `sqm, m2 → m2`; `sqft → ft2`; `rpm, round per minute, rounds per minute → rpm`; `°` → `deg`. `impgal` has no alias, so it isn't offered.

- [ ] **Step 1: Write the failing tests**, using the Tiger II, Bf 109 and KwK 43 fixture wikitext:
  - Infobox weapon `weight` → two Reads: `{ value: 68.5, unit: 't', note: 'early turret' }` and `{ value: 69.8, unit: 't', note: 'production turret' }`;
  - `armour` `{{convert|25|–|185|mm|in|abbr=on}}` → `{ value: { min: 25, max: 185 }, unit: 'mm' }`;
  - `engine_power` `{{cvt|700|PS|kW hp}}` → `{ value: 700, unit: 'hp_metric' }`;
  - `speed` → notes `'Maximum, road'`, `'Sustained, road'`, `'Cross country'` with `{ min: 15, max: 20 }` for the last;
  - `primary_armament` first Read has `links: ['8.8 cm KwK 43']` and `count: 1` (from "1×");
  - `secondary_armament` first Read has `count: 2` and links containing `'MG 34'`;
  - `manufacturer` → Reads `'Henschel & Son'` and `'Krupp'` with note `'turret'`;
  - `crew` `5 (commander, gunner, …)` → `{ value: 5, unit: null }`;
  - Aircraft specs `max speed kmh` → `{ value: 530 }` and its `max speed note` begins `'at sea level'`;
  - `part_length` `{{cvt|6248|mm}} bore (71 calibres)` → `{ value: 6248, unit: 'mm', note: 'bore (71 calibres)' }`;
  - `stripMarkup("Hull front 45&nbsp;mm<ref>x</ref> <!-- c -->")` → `'Hull front 45 mm'`;
  - a value with an unknown unit (`{{convert|860|L|impgal}}` keeps `L`; a made-up `{{convert|3|furlong}}`) → `unit: null` with `value` kept as the cleaned string.
- [ ] **Step 2: Run** `npx vitest run tests/unit/wiki/wikitext.test.ts` → FAIL. Implement with a brace/bracket-depth scanner (no regex over nested templates). Run → PASS.
- [ ] **Step 3: Commit** `feat(wiki): template parser and spec-box value reading`.

### Task 4: Field mapping to candidates

**Files:**
- Create: `src/core/wiki/mapping.ts` (the table)
- Create: `src/core/wiki/candidates.ts`
- Test: `tests/unit/wiki/candidates.test.ts`

**Interfaces:**
- Consumes: `Article`, `Entity`, the labels map (Task 2); `findTemplates`, `readEntries`, `UNIT_ALIASES` (Task 3); `toSI`, `UNITS`; `FuzzyDate`.
- Produces:
  ```ts
  export type Origin = 'wikipedia' | 'wikidata';
  export type Candidate =
    | { kind: 'number'; si: number; note: string; origin: Origin }
    | { kind: 'date'; date: FuzzyDate; note: string; origin: Origin }
    | { kind: 'text'; text: string; note: string; origin: Origin }
    | { kind: 'labels'; labels: string[]; note: string; origin: Origin }           // choice values by label
    | { kind: 'rows'; rows: RowCandidate[]; note: string; origin: Origin };         // engines, guns, engagements
  export type RowCandidate = { link: { title: string; text: string } | null; count?: number; numbers: Record<string, number> }; // numbers in SI keyed by column key
  export type Found = { fieldKey: string; candidates: Candidate[]; defaultIndex: number };
  export type AlsoLine = { label: string; text: string };
  export function importableKeys(): Set<string>;   // every field key some mapping fills (for showing the import button)
  export function collectCandidates(article: Article, entity: Entity | null, labels: Map<string, { label: string; enwiki: string | null }>, fieldKeys: Set<string>): { found: Found[]; also: AlsoLine[] };
  ```
- Mapping is keyed by field key (spec §7.3). A mapping whose key isn't in `fieldKeys` is skipped.
- Rules beyond the spec, decided here (ledger them as rulings):
  - A range read into a number field offers its upper bound, with the note "(of 15–20)".
  - Speed fields prefer a candidate whose note contains "maximum" or "max". Otherwise the last list entry is the default (spec §12). Origin defaults per spec §7.3 apply first.
  - Candidates with the same value and kind are collapsed (keeping the first note and origin).
  - Wikidata quantities convert through their unit item: Q11570 kg, Q191118 t, Q11573 m, Q174728 cm, Q174789 mm, Q180154 km/h, Q11574 W (others aren't offered). Dates: precision 9 → `{y}`, 10 → `{y,m}`, 11 → `{y,m,d}`. Deprecated claims are skipped.
  - "Also in the article" lists every non-empty Infobox weapon / Infobox aircraft / Aircraft specs parameter that produced no candidate, except image/caption/name/type flags (`is_*`, `image*`, `caption`, `alt`, `name`, `spec_label`, `ref`, `prime units?`, `more *`).

- [ ] **Step 1: Write the failing tests** with the fixtures (tank field keys from the Tank type, aircraft keys from Aircraft, and so on):
  - Tiger II `combat_weight`: candidates in SI [68500, 69800, 68000 (wikidata)], with default index 1 (69.8 t, spec box last entry);
  - `length_hull` 7.38 m, `length_gun` 10.29 m, `width` 3.75, `height` 3.09, `crew` 5;
  - `speed_road` default 41.5 km/h (≈ 11.528 m/s; check with `toBeCloseTo(41.5 / 3.6)`), with 38 km/h also offered;
  - `speed_offroad` 20 km/h with note containing "(of 15–20)";
  - `range_road` 190 km, `range_offroad` 120 km;
  - `number_built` candidates [492 (spec box), 493, 489 (Wikidata)] with default 0 — Review Focus 5: a duplicate of 492 from a second source collapses into one;
  - `service_entry` default `{ y: 1944 }` with origin `wikidata`, and `retirement` `{ y: 1945 }` from the spec box;
  - `nations` default labels ['Nazi Germany'] (Wikidata), and `manufacturers` spec-box labels ['Henschel & Son', 'Krupp'];
  - `engines` rows [{ link.title 'Maybach HL230', count 1, numbers.power_each ≈ 700 × 735.49875 }];
  - `main_guns` rows [{ link.title '8.8 cm KwK 43', count 1 }], and `secondary_weapons` includes { link.title 'MG 34', count 2 };
  - `also` contains a line with label 'Armour' and text '25–185 mm';
  - Bf 109:
    - `max_speed` 530 km/h, `wingspan` 9.925, `wing_area` 16.05, `empty_weight` 2247, `mtow` 3400, `ceiling` 12000, `climb_rate` 22.7, `crew` 1;
    - `first_prototype` `{ y: 1935, m: 5, d: 29 }`, `service_entry` `{ y: 1937, m: 2 }`;
    - `engines` rows [{ link.title 'Daimler-Benz DB 605', count 1, numbers.power_each ≈ 1475 × 735.49875 }];
  - KwK 43 (Gun keys): `caliber` 0.088 m, `barrel_length` 6.248, `barrel_calibers` 71, `rate_of_fire` 10 (of 6–10);
  - a field key missing from `fieldKeys` produces nothing (drop `combat_weight` from the set → no `combat_weight` Found).
- [ ] **Step 2: Run** `npx vitest run tests/unit/wiki/candidates.test.ts` → FAIL. Implement. Run → PASS.
- [ ] **Step 3: Commit** `feat(wiki): map spec box and Wikidata to field candidates`.

### Task 5: `WikiImporter.read` — the import plan against a card

**Files:**
- Create: `src/core/wiki/importer.ts`
- Modify: `src/core/repo/choice-repo.ts` (add `find(listKey: string, label: string): Promise<ChoiceItem | null>`: label or alias, `foldText` compare, live items only)
- Modify: `src/core/repo/index.ts` (`repos.wiki = new WikiImporter(...)`)
- Test: `tests/unit/wiki/importer-read.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4; `CardTypeRepo.get`, `CardRepo.get`, `ChoiceRepo.find`, `SourceRepo.list`, `MediaRepo.forCard`.
- Produces:
  ```ts
  export type Target = { cardId: string } | { typeKey: string };
  export type PlanRow = {
    fieldKey: string; label: string; section: string;
    current: FieldValue | undefined;
    candidates: Candidate[]; pick: number;              // pick = Found.defaultIndex
    status: 'empty' | 'differs';                        // 'same' rows are not listed
    tick: boolean;                                      // empty → true, differs → false
    choice?: { matched: string[]; created: string[]; refused: string[] };   // per picked candidate; refused = closed list
    links?: { title: string; text: string; cardId: string | null; createTick: false }[];  // rows: match or new
  };
  export type PictureCandidate = ImageInfo & { caption: string; tick: boolean };
  export type ImportPlan = {
    target: Target; article: Article; entity: Entity | null;
    rows: PlanRow[]; same: number; also: AlsoLine[]; pictures: PictureCandidate[];
    existingCardId: string | null;   // a live card already citing article.url (duplicate check)
    name: string;                    // article title, for new cards
  };
  export class WikiImporter {
    constructor(db: SqlDriver, repos: Pick<Repositories, 'cards' | 'cardTypes' | 'choices' | 'sources' | 'media'>, client: WikiClient, ids: IdGen, clock: Clock);
    search(q: string): Promise<SearchHit[]>;
    citedArticle(cardId: string): Promise<string | null>;   // url of a "— Wikipedia" source cited by the card
    read(target: Target, titleOrUrl: string): Promise<ImportPlan | { error: 'not_found' | 'nothing' | 'disambiguation'; links?: string[] }>;
  }
  ```
- Comparison for `status`: numbers equal within 0.5 % of the larger value; dates equal on the parts both have; choice and reference sets equal; text trimmed and case-folded. Rows: a candidate row whose link resolves to a card already in the table is dropped. A rows field with nothing new left is "same".
- A link matches a card of the column's `targetTypes` when the card's name or alternate names fold-equal the link title or text, or the card cites `articleUrl(link.title)`.

- [ ] **Step 1: Write the failing tests** (fixture fetcher, `makeTestRepos`):
  - empty Tank target `{ typeKey: 'tank' }` on "Tiger II":
    - every row has `tick: true` and `status: 'empty'`, and `same` is 0;
    - `name` is 'Tiger II', and `existingCardId` is null;
  - an existing Tiger II card with `crew 5` and `number_built 489`:
    - no `crew` row, and `same` ≥ 1;
    - the `number_built` row is `status: 'differs'`, `tick: false`, with `current.v === 489`;
  - **Review Focus 1:** an existing card whose `combat_weight` the owner edited to 70 t after an earlier import (value `{ v: 70000 }`, no `imported`) gets a `differs` row with `tick: false`;
  - **Review Focus 4:**
    - with "Henschel & Son" saved as `manufacturers` item "Henschel und Sohn" plus alias "henschel & son", the row's `choice.matched` holds that item's key and `created` doesn't include it;
    - "Krupp" is in `created` (quick-add list);
    - on a list with quick-add off (`suspension`, if closed; otherwise set it closed in the test), an unknown label lands in `refused` and also appears in `plan.also`;
  - with a Gun card "8.8 cm KwK 43", `main_guns.links[0].cardId` is that card's id. With no such card it's null, and `createTick` is false;
  - pictures: the spec-box image has `tick: true` when the gallery is empty and `false` when the card already has an image, and non-Commons files are absent;
  - "Zimmerit" → `{ error: 'nothing' }`, "Tiger (disambiguation)" → `{ error: 'disambiguation', links: [...] }`, a missing article → `{ error: 'not_found' }`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/wiki/importer-read.test.ts` → FAIL. Implement. Run → PASS.
- [ ] **Step 3: Commit** `feat(wiki): import plan against a card`.

### Task 6: `WikiImporter.apply` and the edit rule

**Files:**
- Modify: `src/core/wiki/importer.ts`
- Modify: `src/core/repo/card-repo.ts` (`create(input, tx?)`; new `replaceData(id: string, data: CardData, tx: SqlDriver): Promise<void>`, which normalizes every field like `setField`, writes and re-indexes)
- Modify: `src/core/repo/source-repo.ts` (`create(input, tx?)`; `findByUrl(url: string, tx?): Promise<Source | null>`)
- Modify: `src/core/repo/choice-repo.ts` (`addItem(listKey, label, tx?)` accepts a transaction)
- Modify: `src/core/citations/cites.ts` (`mergeKeepingCites`: keep `imported` only when `next.v` deep-equals `prev.v`; the same per row cell)
- Test: `tests/unit/wiki/importer-apply.test.ts`, `tests/unit/core/cites.test.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  export type Choices = { name?: string; rows: { fieldKey: string; tick: boolean; pick: number; createLinks?: string[] /* link titles to create */ }[]; pictures: string[] /* files */ };
  export type ApplyResult = { cardId: string; values: number; pictures: { file: string; ok: boolean }[] };
  // WikiImporter
  apply(plan: ImportPlan, choices: Choices, onPicture?: (file: string, state: 'start' | 'done' | 'failed') => void): Promise<ApplyResult>;
  retryPictures(plan: ImportPlan, cardId: string, files: string[], onPicture?: (file: string, state: 'start' | 'done' | 'failed') => void): Promise<ApplyResult['pictures']>;
  ```
- In one `db.transaction`:
  1. sources: `findByUrl` or `create` (Wikipedia always when any Wikipedia value is applied; Wikidata when any Wikidata value is);
  2. new choice items;
  3. ticked new linked cards (`{ typeKey: first targetType, name: link.text }`, no data). Ruling for the ledger: the spec's "citing that article" is dropped, since citations attach to values and the new card has none. Its own later import finds the article by searching its name. Cost: one search;
  4. the target card: `create` for `{ typeKey }` (name from `choices.name ?? plan.name`), or load the current data.
  
  Each ticked value is written as `{ v, imported: { from, ref, at }, cites: [{ sourceId }] }`. Picked rows are appended with new `_id`s, and each cell gets `imported` and `cites`. Then `replaceData`.
- Pictures run after the commit, one at a time: `client.getBytes(info.url)` → `media.add(cardId, { bytes, nameHint: file })` → `media.update(id, { caption, credit: `${artist} via Wikimedia Commons`, license, licenseUrl, date, sourceId })`. A failure reports `failed` and continues.

- [ ] **Step 1: Write the failing tests:**
  - **New card:** applying the Tiger II plan with all ticks (and the spec-box picture) creates one Tank card named 'Tiger II'.
    - `data.combat_weight` is `{ v: 69800, imported: { from: 'wikipedia', ref: /^Tiger II@\d+$/ }, cites: [{ sourceId: <W source> }] }`.
    - The Wikipedia source has title 'Tiger II — Wikipedia' and url 'https://en.wikipedia.org/wiki/Tiger_II'.
    - The Wikidata source has title 'Tiger II (Q151950) — Wikidata', and `service_entry.cites[0].sourceId` is it.
    - The gallery has 1 image with license, credit ending ' via Wikimedia Commons', and `sourceId` set.
  - **Re-import:** reading again for that card has zero `empty` rows and reuses both sources: no second source with that url (`sources.list()` count unchanged).
  - **Review Focus 3:** reading "King Tiger" with target `{ typeKey: 'tank' }` after the import sets `existingCardId` to the Tiger II card, even though the owner renamed the card "Königstiger".
  - **One transaction:** a stub `replaceData` that throws leaves no new card, source, choice item or linked card (counts unchanged).
  - **Links:**
    - `createLinks: ['8.8 cm KwK 43']` creates a Gun card of that name, and `main_guns.v[0].gun.v` is its id;
    - without it, the row is still added with the gun cell empty;
    - an existing matched card is used, with no new card.
  - **Existing rows:** a card whose `main_guns` already holds the KwK 43 card gets no second row.
  - **Pictures:** a picture whose bytes fetch fails (file missing from fixtures) gives `pictures[0].ok === false`, and the values are still saved.
  - **cites.test.ts:**
    - `mergeKeepingCites({ v: 5, imported, cites }, { v: 6 })` → `{ v: 6, cites }`, with no `imported`;
    - `mergeKeepingCites({ v: 5, imported, cites }, { v: 5 })` keeps `imported`;
    - the same holds for a row cell.
- [ ] **Step 2: Run** `npx vitest run tests/unit/wiki/importer-apply.test.ts tests/unit/core/cites.test.ts` → FAIL. Implement. Run → PASS. Then run the full `npx vitest run` → all green.
- [ ] **Step 3: Commit** `feat(wiki): apply an import in one transaction, then pictures`.

### Task 7: Article search dialog and entry points

**Files:**
- Create: `src/ui/wiki/ArticleSearch.tsx` (dialog: search box, hits with description and thumb, paste-a-link, loading "Reading <title>…" with Cancel, errors, disambiguation list)
- Create: `src/ui/wiki/useWikiImport.ts` (TanStack mutation wrappers; maps `WebError.kind` to copy)
- Modify: `src/ui/card/CardView.tsx` (button `card-import-wiki` "Import from Wikipedia…" beside `card-edit-type`)
- Modify: `src/ui/shell/NewCardDialog.tsx` (button `new-card-wiki` "From Wikipedia…"; enabled once a type is picked)
- Modify: `src/ui/App.tsx` routes (`/import/wiki?card=<id>` and `/import/wiki?type=<key>&q=<name>`)
- Test: `tests/unit/ui/wiki-search.test.tsx`

**Interfaces:**
- Consumes: `repos.wiki.search`, `citedArticle`, `read` (Task 5).
- Produces: a route page `WikiImportPage` that holds `ArticleSearch` and, once `read` returns a plan, renders `ReviewScreen` (Task 8) with `plan`.
- Test ids:
  - `wiki-search-input`, `wiki-search-submit`, `wiki-hit-<title>`, `wiki-link-input`;
  - `wiki-reading`, `wiki-cancel`, `wiki-error`, `wiki-retry`;
  - `wiki-disambig-<title>`;
  - `wiki-existing-open`, `wiki-existing-import`.

- [ ] **Step 1: Write the failing UI tests** (fixture fetcher through `makeTestRepos`):
  - From a Tiger II card with no cited article, `card-import-wiki` opens the search prefilled "Tiger II", and `wiki-hit-Tiger II` is listed.
  - A card citing the Tiger II article skips the search and shows the review (heading contains 'Tiger II').
  - New card → type Tank → `new-card-wiki` → search "King Tiger" → pick → review heading 'Tiger II'.
  - When a Tiger II card already cites the article, the new-card flow shows "Tiger II is already in your library." with `wiki-existing-open` navigating to that card.
  - A fixture miss shows `wiki-error` "Couldn’t reach Wikipedia. Check your connection and try again.", and `wiki-retry` retries.
  - "Tiger (disambiguation)" shows "This is a list of articles; pick one of them" and `wiki-disambig-*` entries.
  - "Zimmerit" shows "Nothing to import from this article."
  - A custom type with every common section removed and only a text field `c_notes` shows no `card-import-wiki` button (spec §5: only types with a matching field; uses `importableKeys()`).
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/wiki-search.test.tsx` → FAIL. Implement (with `ReviewScreen` as a stub that renders the heading `Import from “<title>”`). Run → PASS.
- [ ] **Step 3: Commit** `feat(ui): Wikipedia article search and import entry points`.

### Task 8: Review screen, apply, "W" marker

**Files:**
- Create: `src/ui/wiki/ReviewScreen.tsx`
- Create: `src/ui/wiki/PictureStrip.tsx`
- Modify: `src/ui/fields/citation-mark.ts` (or the component that renders citation marks next to values): a "W" mark with title "From Wikipedia, <date>" / "From Wikidata, <date>" when `value.imported` is set
- Modify: `src/ui/queries.ts` (after apply: invalidate card, cards, library, choices, sources, media queries)
- Test: `tests/unit/ui/wiki-review.test.tsx`

**Interfaces:**
- Consumes: `ImportPlan`, `Choices`, `repos.wiki.apply`, `retryPictures` (Tasks 5–6); unit display (`displayUnit`, `formatQuantity`).
- Layout per spec §8:
  - rows grouped by section in type order, showing the current value and the picked candidate in the owner's units;
  - a dropdown when there are several candidates, labelled "<value> · <note> · spec box|Wikidata";
  - "+ “X” is new" for created choice labels;
  - links shown "→ your card “X”" or with a checkbox "→ new <Type> card";
  - conflicts collapsed past 5 as "N conflicts ▸";
  - "N values already match ▸", "Also in the article (N) ▸", then the picture strip.
- Test ids:
  - `review-name`, `review-row-<fieldKey>`, `review-tick-<fieldKey>`, `review-pick-<fieldKey>`;
  - `review-link-create-<fieldKey>-<i>`, `review-same`, `review-also`;
  - `review-picture-<i>`, `review-apply` (label "Apply N"), `review-cancel`, `picture-retry`;
  - `imported-mark` on the card page.

- [ ] **Step 1: Write the failing UI tests:**
  - New Tiger II from Tank:
    - `review-apply` reads "Apply" followed by the ticked count;
    - change `review-pick-combat_weight` to the 68.5 t option, then apply;
    - the app lands on the new card, and its combat weight shows 68.5 t (in imperial prefs, 75.5 short tons — use the owner's units through the existing formatter);
    - the toast "Imported … values and 1 picture from Tiger II." appears.
  - Unticking `review-tick-nations` leaves Nations empty on the card.
  - An existing card with number built 489 shows `review-row-number_built` unticked, with 489 beside 492; `review-same` shows "N values already match".
  - `imported-mark` appears next to Combat weight. After editing combat weight on the card, it's gone, and the citation mark remains.
  - Cancel writes nothing (card count unchanged).
  - A failed picture shows "1 picture couldn’t be downloaded" with `picture-retry`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ui/wiki-review.test.tsx` → FAIL. Implement. Run → PASS, then the full suite plus `npx tsc --noEmit` and `npx eslint src tests`.
- [ ] **Step 3: Commit** `feat(ui): import review screen, apply and imported marker`.

### Task 9: End-to-end

**Files:**
- Modify: `tests/e2e/app.ts` (`launchApp({ webFixtures?: string })` sets `ARMORY_WEB_FIXTURES`)
- Create: `tests/e2e/phase6c.spec.ts`

- [ ] **Step 1: Write the E2E test** (app launched with `webFixtures: resolve('tests/fixtures/wiki')`):
  1. New card → Tank → From Wikipedia… → search "Tiger II" → pick.
  2. In the review, keep the defaults with the spec-box picture ticked, then Apply.
  3. The card page shows name "Tiger II", combat weight "69.8 t", top speed (road) "41.5 km/h", a cover image, and an `imported-mark`.
  4. Import from Wikipedia… again → the review shows `review-same` and no ticked rows ("Apply 0" disabled) → Cancel.
  5. Sources page lists "Tiger II — Wikipedia".
- [ ] **Step 2: Run** `npm run test:e2e -- phase6c` → FAIL first (before the env wiring), then PASS. Then run the full `npm run test:e2e` in the background → all pass.
- [ ] **Step 3: Commit** `test(e2e): Phase 6 Round C Wikipedia import`.
