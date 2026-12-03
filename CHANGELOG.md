# Changelog

All notable changes to Armory Codex are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.0] - 2026-12-03 — Phase 3: Relations and lineage tree

### Added
- Link cards to each other with typed relations: successor/predecessor, variant, derived from, prototype,
  faced in combat, designed to counter, shares chassis with, escorted, combined arms with. Enter a link once
  and it shows on both cards, worded from each side ("Successor of" on one, "Predecessor of" on the other).
- A Related panel on every card: relations grouped by kind with notes, add and remove (with undo), vehicles
  that share the same main gun or engine (worked out automatically), and the existing links.
- A Lineage page (also "Show lineage" from a card): pick a family or a card and see predecessors, variants
  and successors as a tree, one generation per row, ordered by date within each row, with a legend for the
  kinds of link. Cards just outside a family appear faded. A loop entered by mistake is shown, not hidden.
- Your own relation types in Settings (with reverse wording or "same both ways"); deleting one says how
  many links it removes.
- Sample data now includes well-known relations (T-34 → T-34-85, KV-1 → IS-2, Spitfire IX vs Fw 190…).

## [0.2.0] - 2026-12-03 — Phase 2: Library, search and filters

### Added
- The library is now the home screen: a grid of name-plate tiles (role, nation, service years and three key
  figures such as main gun, front armor and weight) or a table with the columns you choose, including
  calculated values. Click a column to sort; cards with no value always sort last.
- Filters that combine: card type, nation, operator, family, role, era, years in service (with an option to
  include prototypes), main gun caliber, gun type, a specific gun, armor by zone (effective or physical,
  hull upper front by default), top speed, conflict and outcome (a war includes its battles), tags,
  collections, words, and a condition on any other field.
- Ctrl+K search over names, designations, notes, history and track record, with the matching words
  highlighted. "Kursk" finds every vehicle that fought there; a gun's name finds every vehicle that mounts it.
- Tags with colours, collections you fill by hand, and smart collections that save a filtered view
  (filters, sort, grid or table, columns) and stay up to date. Tag and collect cards from their page, or
  select rows in the table and act on all of them.
- Opening a card and pressing Back returns to the library exactly as you left it.
- Settings: load 20 sample tanks and aircraft (with their guns, engines and battles) to try things out,
  remove them again in one step without touching your own cards, and rebuild the search index.
- Filters and search stay fast with thousands of cards (about 50 ms at 5,000 cards).

## [0.1.0] - 2026-12-02 — Phase 1: Foundations

### Added
- Desktop app (Tauri 2, Windows) that stores everything in a local SQLite library and works offline.
- Five built-in card types: **Tank** and **Aircraft**, plus **Gun**, **Engine** and **Conflict** cards
  that vehicles link to. Types, sections and fields are stored as data, ready for custom types later.
- Every field from the brief: identity, origin, service dates (year, month or day, optionally
  approximate), operators, history, track record, assessment and rating; tank armament, armor zones,
  mobility, crew and dimensions; aircraft armament, defenses, performance, crew, dimensions and weights;
  gun ballistics with ammunition and penetration tables; engine specifications; conflict details.
- Calculated values: effective armor per zone (angle from vertical by default, or from horizontal per row),
  power-to-weight, wing loading and thrust-to-weight.
- Units stored in SI and shown in metric (the metric/imperial switch arrives in phase 6).
- Card view with collapsible sections that remember their state, click-to-edit fields that save as you
  type, a "Hide empty fields" reading mode, and a linked-cards panel showing what a card points to and
  what points to it.
- Editors for text, lists, numbers with units (accepts "1,347" and "~1300"), dates, choices with on-the-fly
  additions, links to other cards (with "create" for new guns, engines and conflicts), tables of rows with
  nested rows, and rich text with headings, lists, tables, links and `@` card mentions.
- Card list with accent- and script-insensitive name search ("ис" finds "ИС-2", "skoda" finds "Škoda",
  "lodz" finds "Łódź").
- Edits are kept safe under quick or interrupted use: rapid successive changes to tables, multi-choices and
  lists all stick, Escape reverts even while a save is in progress, renames and pending typing are saved
  when the window closes or the card is left, and pressing Enter quickly links an existing gun or engine
  instead of creating a duplicate.
- Deleting a card can be undone; deleted cards still linked elsewhere show as "(deleted)".
- Automatic daily backup of the database (last 7 kept), plus a copy before any database upgrade.
- `docs/sync-plan.md` describing how a phone app and sync server would be added.
