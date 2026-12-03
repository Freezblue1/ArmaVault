# Armory Codex — Phase 5 design: media, annotation, sources and citations

Date: 2026-12-03
Status: draft, awaiting approval
Builds on: the main design (§7.9 media and sources, `FieldValue.cites`), Phases 1–4.

## 1. Intent

Pictures and provenance. Every card gets a gallery of photos and drawings; any image can be annotated
(labels, arrows, zones, numbers) with labels that stay linked to the card's data, so an armor schematic
always shows the current thickness; and every value or paragraph can say where it came from.

**Done when:** the owner can paste or drop images onto a Tiger I card, set a cover that shows on its
library tile, annotate a side schematic with a zone whose label shows "Hull upper front" thickness from
the armor table (and changes when the table changes), export it as PNG, and cite the front armor value
and a history paragraph to "Jentz, Panzer Tracts 5-4, p. 12" — all surviving a restart; the source's
page lists both citations.

## 2. Goals, non-goals, anti-goals

**Goals**
- Galleries on every card type: add by file picker, drag-and-drop of files from Explorer, Ctrl+V paste;
  caption, credit, date, licence (+ link), source; reorder; remove with undo; set cover.
- Thumbnails generated on import; library tiles, graph boxes and the card header show the cover.
- Annotation editor with linked and free labels, arrows, zones (rectangle, freehand outline), numbered
  markers; editable later; export PNG.
- Sources (book, website, video, document) entered once; citations per field and per table cell (cite by
  field), several per value, with page/timestamp and note; citations inside rich text; a Sources page.

**Non-goals (this phase)**
- Fetching images from web links or dragged web images (owner copies and pastes instead).
- A "citing now" mode that cites every edited field automatically (owner chose cite by field).
- Library filters on media or citations ("has images", "cited from X").
- Video or PDF files in galleries; SVG images.
- Exporting the gallery or media in a backup archive (phase 6).

**Anti-goals**
- Losing an image or an annotation the owner made (half-written files, a crash mid-import, an undo that
  doesn't restore).
- A diagram that silently shows a wrong or blank value after the card changed.
- Citations that point at nothing without saying so.
- A library that slows down once there are thousands of images (budget: ~50,000 images, main design §11).

## 3. Decided by the owner

- Annotation labels can be **linked** to the card's data (any field or a table cell, incl. computed
  values such as effective armor); free-text labels remain available.
- Citations **link to sources** entered once (not free text); a citation adds page/timestamp and an
  optional note.
- **Cite field by field** (no automatic "citing now" mode).
- Everything in the conversation playbacks: the editor (tools, linked label picker with prefix, red "—"
  for a broken link, autosave, PNG at original size, marker on annotated thumbnails), the Cite action and
  markers, rich-text citations, the Sources page with "cited by" and delete warning, the gallery strip and
  viewer, cover on tiles/graph/header, dedupe, accepted formats, no sample images.
- Technical approach left to the builder; chosen approach in §4.

## 4. Approaches considered

| Part | Chosen | Alternatives and why not |
|---|---|---|
| Image storage and thumbnails | **Rust**: hash, store, decode and thumbnail on import (crates `image`, `sha2`), off the UI thread | In the webview via canvas: no native work, but large photos stutter the UI and format quirks become ours. No thumbnails: ruled out by the brief. |
| Annotation editor | **Own SVG layer over the image** in React; PNG export by drawing image + SVG onto a canvas | Konva/Fabric canvas library: handles and export built in, but a large dependency, linked labels need workarounds, and canvas is hard to test in jsdom. |
| Citations | **Inside `FieldValue.cites`** (main design) and a rich-text citation mark, plus a derived `citation_index` table rebuilt on every card write | A separate citation table as the only record: duplicates field data and can drift from it. |

## 5. Data model (migration 005)

```
media        (id, sha256 UNIQUE, ext, mime, width, height, bytes, has_alpha, created_at, updated_at, deleted_at, is_sample)
card_media   (id, card_id → card, media_id → media, caption, credit, source_id → source NULL, date JSON NULL,
              license, license_url, sort REAL, created_at, updated_at, deleted_at, is_sample)
annotation   (id, card_media_id → card_media UNIQUE, shapes JSON, created_at, updated_at, deleted_at, is_sample)
source       (id, kind CHECK IN ('book','website','video','document'), title, author, publisher, year,
              url, notes, created_at, updated_at, deleted_at, is_sample)
citation_index (card_id, path, row_key NULL, source_id, location: 'field' | 'text')   -- derived, no std columns
               -- row_key is the full row path for nested tables, e.g. "ammo:r1/penetration:r3"
card.cover_media_id → card_media.id (column exists since 001; now used)
```
- One `media` row per distinct file (sha256); a picture on two cards is two `card_media` rows on one file.
- **The same picture twice on one card** (builder's call): adding a picture that is already in this
  card's gallery is refused with "Already in this gallery" (at most one live `card_media` per card and
  file). Re-adding a picture whose entry was removed brings that entry back with its caption, credit,
  source, annotation and place (not its cover status).
- `card_media.date` is a FuzzyDate. `sort` is a REAL so reordering writes one row.
- Removing an image soft-deletes its `card_media` (undo restores). A file is deleted from disk only by
  the cleanup in §6.3, never at removal time.
- Annotations belong to a card's use of an image (`card_media`), because linked labels read that card.
- `citation_index` is rewritten by `writeCardIndex` from `data` (field and cell `cites`, and citation
  marks inside rich-text fields), so "cited by" and delete counts are a lookup. `INDEX_VERSION` goes to 2
  so existing libraries rebuild once.
- Deleting a source soft-deletes it; citations keep its id and show "(deleted source)".
- **Images count as uses of a source** (builder's call, from the anti-goal): `citedBy`/`usage` also read
  live `card_media.source_id` (location `'image'`, label = caption or "Image N"); the delete warning
  counts them; the viewer shows "(deleted source)".
- "Cited by" and usage counts list live cards only; citations on cards in the trash come back with the card.
- Sample data: no images; `deleteSamples` also removes `card_media`/`annotation` rows on sample cards
  (foreign keys are on) and sources with `is_sample`.

## 6. Media pipeline

### 6.1 Core interface

```ts
type MediaInfo = { sha256: string; ext: 'jpg' | 'png' | 'webp' | 'gif'; mime: string; width: number; height: number; bytes: number };
interface MediaStore {
  importFile(path: string): Promise<MediaInfo>;                 // file dropped from Explorer
  importBytes(bytes: Uint8Array, nameHint?: string): Promise<MediaInfo>; // paste, file picker
  url(sha256: string, ext: string, size: 'thumb' | 'view' | 'original'): string; // for <img src>
  listFiles(): Promise<string[]>; removeFile(sha256: string, ext: string): Promise<void>; // cleanup
}
class MediaRepo {   // in core, uses SqlDriver + MediaStore
  forCard(cardId): Promise<CardImage[]>;                       // live, by sort; with url thumb/view/original
  add(cardId, input: { path } | { bytes, nameHint? }): Promise<CardImage>; // import + card_media row; first image becomes cover
  update(cardMediaId, patch: { caption?; credit?; date?; license?; licenseUrl?; sourceId? }): Promise<void>;
  move(cardMediaId, beforeId | null): Promise<void>;
  remove(cardMediaId): Promise<void>; restore(cardMediaId): Promise<void>;
  setCover(cardId, cardMediaId | null): Promise<void>;
  annotation(cardMediaId): Promise<AnnotationShape[]>; saveAnnotation(cardMediaId, shapes): Promise<void>;
  cleanup(): Promise<{ removed: number }>;                     // deletes files no live or soft-deleted card_media uses
}
```
- Node adapter for tests writes into a temp folder and reports sizes from the file header (no real
  thumbnails); Tauri adapter calls Rust.

### 6.2 Rust

- Commands `media_import_path(path)` and `media_import_bytes(bytes, name_hint)`: read, check format by
  content (JPEG, PNG, WebP, GIF; anything else, SVG included, is refused with a clear message), sha256,
  write to `media/<ab>/<sha256>.<ext>` via a temp file + rename (no half-written files), skip if it
  exists, decode, write thumbnails, return `MediaInfo`. Limit 100 MB per file. EXIF orientation is
  applied when decoding, and `width`/`height` are the upright size, so thumbnails, the editor and
  annotation coordinates all agree (the original file is stored untouched).
- Thumbnails: `media/thumbs/<sha256>_320.jpg` (tiles, strip) and `_1600.jpg` (viewer, editor
  background), longest side, JPEG quality 82; images with transparency get PNG thumbnails instead.
  Smaller originals are not upscaled (the `view` URL then serves the original). GIFs use the first frame.
  (Builder's call: JPEG instead of the main design's WebP — the `image` crate encodes WebP lossless
  only, which makes photo thumbnails several times larger.)
- Files are served to the webview through a custom protocol `media://` restricted to the library's
  `media/` folder (no path traversal); `MediaStore.url` builds those URLs.
- Imports run on Tauri's async command pool so the UI never blocks; several images import in parallel.
- PNG export save: `tauri-plugin-dialog` save dialog + a `fs_write_bytes` command. E2E bypass: when the
  app runs with the test library override, an env var names the export path and the dialog is skipped.

### 6.3 Cleanup

- Files whose `media` row has no `card_media` (live or soft-deleted) are deleted at app start (after
  bootstrap, in the background) together with their thumbnails and `media` row. Soft-deleted
  `card_media` older than 30 days are purged first. So undo always works within a session and for a
  month after.

## 7. Annotation

### 7.1 Shapes (vector JSON, in image pixel coordinates of the original)

```ts
type LabelText = { kind: 'free'; text: string } | { kind: 'linked'; path: string; rowKey?: string; prefix?: string };
type AnnotationShape =
  | { id; type: 'label'; x; y; text: LabelText; color; size }
  | { id; type: 'arrow'; from: {x,y}; to: {x,y}; color; width }
  | { id; type: 'zone'; rect: { x, y, w, h } | null; points: {x,y}[] | null; label?: LabelText; color }
  | { id; type: 'number'; x; y; n: number; color };
```
- Linked text resolves at display time from the card: `path` is a field path (`max_speed`), a table
  cell (`armor` + `rowKey` + column, written `armor.thickness` with `rowKey`), or a computed value
  (`armor.effective`). Values format with unit like the card view. A missing field/row shows "—" in
  the alert colour with a tooltip "This value no longer exists on the card".
- Colours: the app palette (gunmetal, alert red, olive, signal yellow, white); widths 2/4/6 px at
  original scale.

### 7.2 Editor

- Opens from the image viewer ("Annotate") as a full-window overlay; background is the `view` image,
  drawn scaled to fit with zoom (wheel) and pan (space-drag).
- Tools: Select (move, resize via handles, delete with Del), Zone (rectangle drag), Outline (click
  points, double-click to close), Arrow, Number (auto-increments), Label. Undo/redo (Ctrl+Z / Ctrl+Y),
  50 steps.
- Side panel for the selected shape: colour, width; for labels and zone labels "Shows: free text /
  card value" with a picker listing the card's fields and table cells (armor rows by zone name) and an
  optional prefix.
- Autosave 600 ms after the last change and on close (pending-saves flush), like the graph.
- Export PNG: draws the original image at full size plus the shapes (linked values as currently
  resolved) onto a canvas, then save dialog. Default file name `<card name> - <caption or index>.png`.
  Images larger than the canvas limit (longest side over 16,384 px or 268 MP) are exported scaled down to
  fit, and the editor says so.
- Annotated images: badge on the gallery thumbnail; the strip thumbnail shows the drawing over it
  (SVG overlay on the thumbnail, not a re-rendered file).

## 8. Sources and citations

```ts
type Source = { id; kind: 'book' | 'website' | 'video' | 'document'; title; author?; publisher?; year?; url?; notes? };
class SourceRepo { list(q?); get(id); create(input); update(id, patch); remove(id); restore(id);
  citedBy(id): Promise<{ cardId; cardName; path; label; rowKey?; location: 'field' | 'text' }[]>;
  usage(id): Promise<number> }
// Citation (exists): { sourceId; page?; timestamp?; note? }
```
- **Cite action:** every field row and every table cell gets "Cite" beside Edit (reading and edit mode).
  Popover: search sources by title/author, or "New source" inline (kind, title, author, year, url);
  then page (books/documents) or timestamp (videos), and note. Saving appends to that value's `cites`
  through the existing save path (undo via Escape before save as today). Existing citations are listed
  in the popover with edit and remove. Citing an empty field is allowed (records where the absence was
  checked) — builder's call. Calculated values (effective armor, power-to-weight…) have no Cite action:
  cite the inputs they come from.
- **Edits keep citations:** every save path (scalar, choice, reference, rich text, table cells) merges the
  new value into the existing `FieldValue`, keeping `cites` (and `approx`/`imported`); clearing a value
  keeps the citations; deleting a table row removes its citations with it.
- **Markers:** superscript numbers after the value, numbered per card in reading order; hover shows
  "Author, Title, p. 12 — note", click opens the source (its url opens in the system browser).
- **Rich text:** a TipTap mark `citation` with attrs `{ sourceId, page?, timestamp?, note? }`; the
  toolbar/selection menu gets "Cite"; renders as a superscript number after the marked text.
- **Sources page** (`/sources`, sidebar under Timeline): searchable list by title/author with kind and
  usage count; source page with fields and "Cited by" (card, field label, or "in History" for text);
  Delete says "Cited N times; those citations will show (deleted source)", undo toast.
- **Gallery source:** the image viewer's Source field uses the same picker.
- Quick search (Ctrl+K) also finds sources by title/author (builder's call).

## 9. UI

- **Card page:** the gallery strip replaces the placeholder: thumbnails 120 px tall, "+ Add images"
  (file picker, multiple), drop zone over the whole card page while files are dragged, Ctrl+V anywhere on
  the card page (not inside a text editor) adds the pasted image; progress per importing image; refused
  files listed with the reason. Drag thumbnails to reorder. Cover marked with a star.
- **Viewer:** large image (the `view` size; "Open original" shows full size), caption, credit, date,
  licence + link, source; buttons Annotate, Set as cover, Remove (undo toast), previous/next.
- **Cover:** card header shows it beside the name; library grid tiles show it (thumb); graph boxes show a
  small square; no cover → current look.
- Empty strip text: "No images yet. Add, drop or paste photos and drawings."

## 10. Rules (pinned)

- Accepted: JPEG, PNG, WebP, GIF up to 100 MB; refused files are reported, never half-imported.
- The first image added to a card without a cover becomes its cover; removing the cover image picks the
  next by order (or none).
- Linked labels never cache values; they always read the card as it is now.
- Citations are kept when the value changes (they cite the field, not a specific value).
- Thumbnails 320 and 1600 px; a library with 50,000 images still opens in under 1 s (tiles load
  thumbnails lazily as they scroll into view).

## 11. Testing

- Unit (core): MediaRepo add/dedupe/sort/move/remove/restore/cover rules/cleanup (node adapter);
  annotation save/load; linked label resolution incl. broken links and computed values; SourceRepo CRUD,
  citedBy for field, cell and rich-text citations, delete counts; citation_index rebuild; sample deletion
  with media rows.
- Rust: format sniffing (incl. SVG refused), hash naming, atomic write, thumbnail sizes, no upscale,
  path traversal refused by the protocol.
- UI: gallery add (bytes), reorder, remove + undo, set cover shows on tile; viewer metadata edit; cite a
  field and a cell, markers numbered, popover edit/remove; rich-text cite; Sources page cited-by and delete
  warning; annotation editor: add zone + linked label, value updates after editing the card, broken link
  shows "—", undo/redo, autosave flush.
- E2E: paste/drop an image (via the import command with a test image file), set cover, annotate with a
  linked label, change the armor value and see the label change, export PNG to a temp path, cite a field
  and a paragraph, restart, everything still there and the source lists both citations.

## 12. Builder's calls (owner may override)

- JPEG/PNG thumbnails instead of WebP (§6.2); sizes 320/1600.
- Custom `media://` protocol; `tauri-plugin-dialog` for the PNG save dialog.
- Files cleaned up at start-up; removed images restorable for 30 days.
- Citing an empty field allowed; quick search finds sources.
- Annotations attach to a card's use of an image, not to the file shared between cards.
- Same picture twice on one card refused; a removed picture re-added comes back with its details.
- Images count as uses of a source (cited-by, delete warning).
- Calculated values can't be cited; edits and clearing keep citations.
- EXIF orientation applied; oversized PNG exports scaled to the canvas limit with a note.
- Gallery reordering uses pointer dragging (works alongside Tauri's file drop).
