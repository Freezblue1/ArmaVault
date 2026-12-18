# Changelog

All notable changes to Armory Codex are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed
- **The Tank card follows a twelve-section research outline**: Identity and history, Basic specs,
  Mobility, Armor, Firepower, Crew and ergonomics, Combat record, Variants and derivatives, Operators
  and exports, Modernizations and conversions, Comparison and assessment, Legacy and preservation.
  New fields cover production, empty weight, ground clearance, gears and steering, fuel capacity and
  consumption, obstacle crossing, turning, weak points, fire suppression, loading and reload, gun
  elevation and traverse, rangefinder and night vision, radio, ammunition storage, variants,
  modernizations and surviving vehicles.
- Each Tank section ends with a notes box. While it's empty, it shows that section's checklist in
  grey.
- Your existing Tank cards keep every value, and the fields you renamed, hid or added yourself come
  along to the matching new section (fields you'd deleted can still be restored there). A snapshot of
  your library is saved just before, as `armory-<date>-pre-tank-sections.db`. Aircraft, Gun, Engine
  and Conflict cards are unchanged.
- When you open a card that has anything filled in, its empty sections start collapsed; click one
  to open it. A new card shows every section open while you fill it in, and a section holding a
  citation stays open.
- Comparing a Tank with an Aircraft lines up the facts both have (nations, number built, service
  dates, operators, rating) in one row.
- New units: torque (N·m / lb·ft), fuel consumption (L/100 km / US gal/100 mi), percent and time.

### Fixed
- **Back up now** first saves the text you're still typing, so the backup has your latest edit.
- A finished backup is written to disk before it gets its final name, so pulling a USB drive right
  after it finishes can't leave a broken .zip behind.
- **Delete sample data** waits for a running backup to finish. Before, a few pictures could be left
  out of a backup made at that moment.

## [0.6.0] - 2026-12-15 — Phase 6: Comparison, custom types, Wikipedia import, backup and the Trash

### Added — Round D: Backup, the Trash, moving the library, installer
- **Trash** in the sidebar, with a count. Everything you delete waits there until you delete it for
  good: cards, pictures, sources, collections, smart collections, tags, comparisons, graph layouts,
  relations, relation types and choice lists. Filter by Cards · Pictures · Sources · Other, search by
  name, and **Restore** or **Delete forever** one item or a selection; **Empty Trash** clears it all.
  Restoring brings back what went with the item (a collection's members, a tag's links, a relation
  type's relations); restoring a picture brings back its card. Before deleting forever you're told
  what points at it ("Linked from 3 other cards; those links will show as “Deleted card”"). Nothing is
  removed on a timer any more; the 30-day purge of removed pictures is gone.
- Links to a card deleted for good read **Deleted card**, citations of a deleted source **Deleted
  source** (“(in the Trash)” while it can still come back), and filters on a deleted tag or collection
  **Deleted tag** / **Deleted collection**.
- **Settings → Library & backup**: where the library is and how big; **Show in folder**.
- **Back up now…** writes one `.zip` holding the database and every picture, with a progress bar and
  Cancel, and says what it holds ("Backed up 312 cards and 140 pictures (1.2 GB)"). It's taken from a
  consistent copy, so you can keep working; deleting forever and cleaning up pictures wait for it.
- **Automatic backups** when the app starts: pick a folder, daily, weekly or monthly, keeping the last
  2, 4, 8 or 12. Only the app's own “Armory Codex auto-backup <date>.zip” files are ever rotated out. A
  failed one is shown once at start and in Settings ("The folder D:\Backups isn’t available.").
- **Restore from a backup…** shows what the backup holds and what you have now, then unpacks it into a
  new folder beside your library, checks it, and restarts into it. Your current library is kept as it
  was. A backup from a newer version of the app is refused before anything is written; missing pictures
  are named before you go ahead, and the unpacked copy is removed if you don't.
- **Move…** copies the library to a folder you pick, checks the copy, and restarts into it. It warns
  before moving into OneDrive, Dropbox, Google Drive or iCloud. Old library folders are listed with
  their size, to open or delete after asking (never a folder that holds the library in use or your
  automatic backups). A move that fails or is cancelled removes what it copied; the folder you picked
  stays. **Locate…** finds a library whose folder went missing, and automatic backups wait until it's
  back, so a stand-in library never rotates your real backups away.
- If a restored or moved library won't open, the start screen offers **Go back to** the library you
  had before.
- **Installer**: `Armory Codex_0.6.0_x64-setup.exe`, per-user (no administrator prompt), with a Start
  menu shortcut. Uninstalling never deletes the library. `npm run app:bundle` builds it; see README →
  Install for the SmartScreen note.

### Fixed — Round D: Phase 5 leftovers
- A source's “Cited N times” matches its “Cited by” list.
- **Hide empty** hides a field that has only a citation and no value.
- **Delete sample data** says when it will also remove pictures you added to sample cards.
- A drawing that fails to save says “Couldn’t save the drawing.” with **Try again**, and stays in the
  editor.
- A calculated label whose inputs are empty shows “—” instead of being marked as gone.
- Citing a new source on a value saves both in one step, so a failed save leaves no stray source.
- Undo after removing a cover picture no longer overrides a cover you picked since.
- A picture pasted or dropped over 100 MB is refused before it's read; half-written picture files left
  by a crash are cleaned up at start; exports are only written where you picked in the Save dialog.
- The graph stays busy until every overlapping “show neighbours” or drop has finished.
- Tauri crates and plugins are pinned to exact versions.

### Added — Round C: Import from Wikipedia
- **Import from Wikipedia…** on a card page, and **From Wikipedia…** in the New card dialog. Search
  English Wikipedia (results with their short description and a thumbnail) or paste an article link.
  Redirects are followed ("King Tiger" opens "Tiger II"); a disambiguation page lists its articles to
  pick from. A card that already cites an article opens it directly, with **Different article…** to search
  again. If the article is already in your
  library, you're told so, with **Open it** and **Import into it**, so no duplicate card is made.
- Values come from the article's spec box and its Wikidata item: countries, makers, designers, dates,
  number built, weights, dimensions, crew, speeds and ranges, ceiling and climb rate, suspension and
  transmission, calibre, barrel length and rate of fire, engine power and displacement, conflict dates,
  place and outcome, plus engines, guns and conflicts as table rows linked to your cards. Units are
  converted ("PS", "tonnes", "ft in", "km/h", "kn", "sq m"…); a unit the app doesn't know, an ambiguous
  "tons", or a figure in a unit that doesn't fit the field (a distance given as a speed) is left out.
- A **review screen** before anything is saved, grouped like the card. Empty fields come ticked;
  values that differ from the card come unticked, with the card's value beside them; values that
  already match are only counted ("4 values already match"). Where the article gives several figures
  (Tiger II: 68.5 t early turret, 69.8 t production turret, 68 t on Wikidata), a dropdown offers each,
  with its note and source. New choice items are marked "+ new"; a list closed to new items isn't added
  to. Historical country names ("Nazi Germany", "Empire of Japan") match the built-in nations. Linked guns, engines and conflicts match your cards by name, alternate name or the article they
  cite; a missing one is offered as "→ new Gun card", unticked. Figures that fit no field are listed
  under **Also in the article**.
- **Pictures** from Wikimedia Commons, with their licence; the lead picture is ticked when the gallery
  is empty. They're downloaded at most 2560 px wide after the values are saved, with caption, credit
  ("… via Wikimedia Commons"), licence, date and source filled in; a picture that fails can be retried.
- Applying writes the values, new choice items, new linked cards and sources in one go: if anything
  fails, nothing is saved. Each imported value cites "<Article> — Wikipedia" or "<Item> (Q…) —
  Wikidata" (one source per article, reused on later imports) and shows a small **W** with the source
  and date. Editing the value removes the W; the citation stays.
- Network access goes only through a new Rust command limited to Wikipedia, Wikidata and Wikimedia
  Commons (including its picture hosts) over HTTPS, with a 20 s timeout, a 25 MB cap and a User-Agent naming this project. Nothing is fetched
  until you start an import.

### Added — Round B: Custom card types, fields and choice lists
- **Settings → Card types** lists every type with its icon, category, card count and a "Built-in" badge.
  **New type** asks for a name, plural, icon (eight new ones: ship, helicopter, artillery, wheeled
  vehicle, missile, person, document, box), category (Vehicle, listed in the library by default, or
  Reference) and **Start from**: Blank, or an existing type. Starting from a type shares its common
  sections (Identity, Origin, Service…) and copies the rest into sections of the new type's own, with
  the same fields, so a Helicopter made from Aircraft lines up with it in comparisons and filters.
  Each type gets its own roles list. An empty custom type can be deleted.
- The type editor: rename a type, change its icon or category, and pick up to three **Tile figures**
  for its library tiles. Add, rename, reorder (drag or Alt + arrows) and delete sections; shared
  sections are marked and say which other types use them. Common sections can be removed from a custom
  type and added back. Deleted sections are listed at the foot and restore with their fields.
- Fields: add Text, Long text, Number, Range, Date, Choice, Link to card or Table fields. A number says
  what it measures (length, mass, power, thrust, speed and more) and gets matching metric and imperial
  units, a precision and an optional "Better is" (higher or lower) for comparisons. Tables get their own
  columns. Fields can be renamed, given a help line, hidden, reordered and deleted; deleting keeps the
  values on the cards, and **Deleted fields** (and, inside a table, **Deleted columns**) brings them back.
  A field's kind, what it measures and whether it holds several values are fixed once it exists. Built-in
  fields keep their settings but can be renamed or hidden.
- A **Preview** tab shows a sample card of the type as you edit it, and a card page's **Edit <Type> fields…**
  opens its type in the editor.
- **Settings → Choice lists**: every list with its item count and the fields that use it. Add, rename,
  reorder and colour items, see how many cards use each, create lists of your own and delete unused
  ones, and choose whether new items may be added while typing on a card.
- **Merge** an item into another ("3 cards will change from Henschel & Sohn to Henschel. This can't be
  undone."): cards, tables and smart collections all follow, and the old name is kept as another name
  for the item, so typing it on a card picks the kept item. Deleting an item in use offers Merge or
  **Remove from N cards**.
- New types show up everywhere: library type filter and default (every Vehicle type), tiles, new card,
  search, filters, timeline, lineage, graph and comparison.

### Changed
- A card page's buttons wrap onto a second line in a narrow window instead of squeezing the card's name.
- The search index follows what each card's type shows: a deleted field, section or table column stops
  matching filters and tiles, and matches again when restored.

### Added — Round A: Comparison, units and theme
- Compare 2 to 4 cards side by side. Tick them in the library and press **Compare**, or use
  **Compare with…** on a card page; add a card from the extra column, remove one with ×. In each row the
  better value is tinted and starred (higher or lower, whichever is better for that spec: ground pressure
  and wing loading count lower as better; ties are all marked, and a value only one card has is not).
  Armor is lined up by zone and compared on effective thickness, with the plate and angle underneath.
  The main gun is followed to its own card: calibre, barrel length and, for each distance (and plate
  angle, where given), the best round's penetration with its type, e.g. "185 mm · APCBC". Cards of
  different types share the rows they have in common; the others show "—".
- **Hide empty rows** (on by default) and **Differences only**, remembered between visits.
- **Save comparison** gives it a name and a place in the sidebar under Comparisons. A saved comparison
  keeps your column changes as you make them, and can be renamed or deleted from its page. A card moved
  to the Trash stays in its column greyed out as "(deleted)"; a card that is gone for good is left out.
- **Settings → Units**: metric or imperial, plus a unit of your choice for power, speed, thrust and
  ground pressure that overrides the system (e.g. imperial with kW). It applies everywhere: cards,
  library tiles and table, filters, annotation labels and comparisons. Distances in penetration tables
  show in yards and muzzle velocity in ft/s in imperial. Values are still stored in metric.
- **Settings → Appearance**: Light, Dark or Follow Windows (the default, which follows Windows as it
  changes). The app opens in the last theme used without a light flash.
- Sample data: Tiger II and T-34 (1941) gain turret front armor, and their guns (8.8 cm KwK 43 and 76 mm
  F-34) gain a round with penetration at 500 m and 1000 m, so the comparison has something to show.

## [0.5.0] - 2026-12-04 — Phase 5: Media, annotation, sources and citations

### Added
- A picture gallery on every card. Add JPEG, PNG, WebP or GIF images with "+ Add images", by dropping
  files from Explorer onto the window, or by pasting (Ctrl+V) anywhere on the card page outside a text box.
  Several import at once and each reports its own progress; duplicates ("Already in this gallery") and
  unsupported files are refused with the reason. Photos are turned upright from their camera orientation,
  and small and medium previews keep large libraries quick; the original file is kept untouched.
- Drag thumbnails to reorder them (or Alt + arrow keys). The first image becomes the card's cover, shown
  in the card header, on library tiles and on graph boxes; "Set as cover" picks another.
- An image viewer with caption, credit, date (fuzzy, e.g. "c. 1944"), licence and licence link, and a
  source; previous/next, "Open original" (in Windows' image viewer), and Remove with undo. Removed images
  are purged after 30 days.
- An annotation editor for any image: rectangle zones, freehand outlines, arrows, numbered markers and
  labels in the app's colours, with move and resize, undo/redo (50 steps), zoom and pan. Labels — and zone
  labels — can show free text or a live value from the card (any field or table cell, including computed
  values, with an optional prefix such as "UFP "): change the thickness on the card and the label follows;
  a value that no longer exists shows "—" in red. Drawings save themselves as you work and right before
  the app closes; annotated thumbnails show the drawing.
- Export an annotated image as a PNG at the original's full size (very large images are scaled to the
  canvas limit, and the editor says so), named after the card and caption.
- Sources (books, websites, videos, documents) with their own page: author, publisher, year, web address
  (opens in your browser), notes, how many times each is cited and where. Cite any field, table cell or a
  passage of rich text (the Cite button in the text toolbar); citations show as numbered markers in reading
  order with the reference on hover. Deleting a source keeps its citations, shown as "(deleted source)",
  with undo. Images can name their source too. Sources show in Ctrl+K search.

## [0.4.0] - 2026-12-03 — Phase 4: Graph and timeline

### Added
- A Graph page: a canvas you fill yourself. Add cards by search, from a collection, a smart collection or
  the library's current filter (up to 300 at a time; the page says how many were left out), or focus on a
  card to bring in everything related to it 1–3 steps out. Each box has "show neighbours" (or double-click)
  and "remove from canvas"; removing never touches the card.
- Lines on the graph are coloured by kind (lineage, rivals, shared design, fought together, custom) with a
  legend and counts; switch kinds on and off, and optionally show vehicles that share a gun or engine and
  plain links between cards (tank → gun, tank → battle).
- New cards are placed next to what they relate to. Drag a card to place it (it stays pinned there);
  Arrange tidies the rest the same way every time; Unpin all lets Arrange move everything.
- Named layouts ("Eastern Front", "Cold War MBTs"): save the canvas as a layout, rename or delete it. A
  layout remembers its cards, positions and visible line kinds, and saves itself as you work, including
  right before the app closes. The scratch canvas is kept until the app is closed. A card deleted from the
  library disappears from layouts and returns to the same spot if restored.
- A Timeline page: each vehicle's service life as a bar, grouped by nation, family, role or type, with the
  same filters as the library. Approximate dates fade in, cards still in service fade out towards today,
  prototype-only cards are hatched, and a note counts cards with no dates. A card with two nations
  appears under both.
- War bands behind the bars (wars whose "Show as timeline band" isn't No), plus lighter bands for the
  battles and campaigns in the shown vehicles' track records; "Edit wars" opens the war list in the library.
- Zoom from the whole century down to single years (buttons, Fit, or Ctrl + wheel around the pointer).
  Only the rows on screen are drawn, so thousands of cards stay quick.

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
