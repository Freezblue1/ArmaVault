# Changelog

All notable changes to Armory Codex are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
