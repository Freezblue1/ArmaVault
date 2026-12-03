# Phase 5 — Media, Annotation, Sources and Citations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Card galleries with thumbnails and covers, an SVG annotation editor with labels linked to card data, and sources cited per field, per table cell and inside rich text.

**Architecture:** Migration 005 adds `media`, `card_media`, `annotation`, `source`, `citation_index`. Rust imports images (sniff, sha256, atomic write, EXIF-upright thumbnails) and serves them over a `media` custom protocol. Core gets a `MediaStore` interface (Node and Tauri adapters), `MediaRepo`, `SourceRepo`, citation storage in `FieldValue.cites` with a derived index, and pure linked-label resolution. The UI adds the gallery strip/viewer, Cite popovers and markers, a Sources page and the annotation editor. Platform-only abilities (file drop, save dialog) reach the UI through a `PlatformServices` context.

**Tech Stack:** as Phase 4, plus Rust crates `image` 0.25 (features jpeg, png, webp, gif), `sha2` 0.10, `tauri-plugin-dialog` 2.x and `@tauri-apps/plugin-dialog` 2.x (exact versions pinned at install).

**Spec:** `docs/superpowers/specs/2026-12-03-phase-5-media-sources-design.md` (P5§N).

## Global Constraints

- All earlier constraints (strict TS, ESLint boundaries: core imports no ui/platform/tauri/react; ui imports no platform/tauri/core/db; std columns + `is_sample`; commits to `main` with Co-Authored-By; push at phase end).
- Formats JPEG, PNG, WebP, GIF only, ≤ 100 MB; SVG and everything else refused with a message (P5§10).
- Thumbnails `media/thumbs/<sha256>_320.<jpg|png>` and `_1600.<jpg|png>`, JPEG q82, PNG when `has_alpha`; no upscaling; EXIF orientation applied (P5§6.2).
- Originals at `media/<first two hex>/<sha256>.<ext>`, written temp-file + rename.
- At most one live `card_media` per (card, media); re-adding a removed one revives it with its details, not its cover status (P5§5).
- `cites` absent on a saved value = keep existing citations; present (even `[]`) = replace. Clearing a cited value stores `{ v: null, cites }`. Deleting a table row drops its citations (P5§8).
- Linked labels never cache values; broken links render "—" in `--alert` (P5§7.1).
- Annotation autosave 600 ms after last change and on close (pending-saves flush).
- Removed images restorable 30 days; unreferenced files cleaned at start-up in the background (P5§6.3).

## Review Focus

1. **Editing, clearing or re-entering a cited value** — citations stay; deleting the table row removes them; a cited cell in a nested table keeps them too. Test in Task 1.
2. **Importing a non-image, an SVG, a truncated JPEG or a 150 MB file** — refused with a reason, no file left in `media/`, gallery unchanged, other images in the same drop still import. Tests in Tasks 2 and 3.
3. **A linked label whose row was deleted, whose field was cleared, or which points at a calculated value** — "—" in red for the first two, the computed value for the third, never a crash. Test in Task 4.
4. **The same picture pasted twice, and a removed picture re-added** — second paste refused with "Already in this gallery"; re-add brings back caption and annotation. Test in Task 3.
5. **Closing the app right after drawing on an image** — the shape is saved. Test in Task 7 (flush), E2E in Task 8.

---

## File Structure

```
src-tauri/src/media.rs                       import, sniff, thumbnails, protocol handler, fs_write_bytes
src/core/db/migrations/005_media.ts
src/core/media/store.ts                      MediaStore, MediaInfo
src/core/repo/media-repo.ts                  MediaRepo
src/core/repo/source-repo.ts                 SourceRepo
src/core/citations/cites.ts                  mergeKeepingCites, collectCitations (fields, cells, nested rows, rich text)
src/core/annotation/shapes.ts                AnnotationShape, LabelText types
src/core/annotation/linked.ts                linkTargets(), resolveLabel()
src/platform/node/node-media.ts              NodeMediaStore (+ image-header.ts)
src/platform/tauri/tauri-media.ts            TauriMediaStore; services.ts (file drop, save dialog)
src/ui/services.tsx                          PlatformServices context
src/ui/media/Gallery.tsx, Viewer.tsx, useImport.ts
src/ui/citations/CiteButton.tsx, CitePopover.tsx, Markers.tsx, SourcePicker.tsx
src/ui/sources/SourcesPage.tsx, SourcePage.tsx
src/ui/annotation/AnnotationEditor.tsx, ShapeLayer.tsx, exportPng.ts
tests/unit/{repo,core,ui}/...; tests/e2e/phase5.spec.ts; tests/fixtures/images/ (tiny jpg/png/gif/webp, rotated jpg, svg, truncated jpg)
```

---

### Task 1: Sources, citation storage and index

**Files:** `005_media.ts` (all five tables per P5§5 incl. `media.has_alpha`; register), `source-repo.ts` (`repos.sources`), `cites.ts`, changes to `normalize.ts` (accept `{ v: null, cites }`), `card-repo.ts` (`setField` merges via `mergeKeepingCites`; new `setCitations`), `index-store.ts` (write `citation_index`; `INDEX_VERSION = 2`), `sample-loader.ts` (delete `annotation`, `card_media` of sample cards, sample sources). Tests `tests/unit/repo/source-repo.test.ts`, `tests/unit/core/cites.test.ts`.

**Interfaces — Produces:**
- `type Source = { id: string; kind: 'book'|'website'|'video'|'document'; title: string; author: string|null; publisher: string|null; year: number|null; url: string|null; notes: string|null; deleted: boolean }`
- `SourceRepo.list(q?: string): Promise<(Source & { usage: number })[]>`, `get(id)` (also returns deleted ones, `deleted: true`), `create(input)`, `update(id, patch)`, `remove(id)`, `restore(id)`, `usage(id): Promise<number>`, `citedBy(id): Promise<CitedBy[]>` with `CitedBy = { cardId; cardName; path: string; rowKey: string|null; label: string; location: 'field'|'text'|'image' }`.
- `type CitePath = { field: string; rowPath?: string; column?: string }` (rowPath = `"<rowId>"` or nested `"<rowId>/penetration:<rowId>"`).
- `CardRepo.setCitations(cardId, at: CitePath, cites: Citation[]): Promise<Card>`.
- `mergeKeepingCites(prev: FieldValue|undefined, next: FieldValue|undefined): FieldValue|undefined` (recurses into rows by `_id`); `collectCitations(type, data): { path; rowKey: string|null; sourceId; location: 'field'|'text' }[]`.

- [ ] **Step 1: Failing tests** — source CRUD/search by title or author (case- and accent-insensitive); `remove` soft-deletes and `get` still returns it with `deleted: true`; setField on a cited number keeps `cites`; clearing it stores `{ v: null, cites }` and the card view value is empty; `setCitations(…, [])` removes them; citing an empty field stores `{ v: null, cites }`; a cited armor cell keeps cites when its thickness is edited via setField of the whole rows value, and loses them when the row is deleted; nested penetration cell citation round-trips with `rowPath`; citing a computed field throws; a rich-text doc with a citation mark yields a `'text'` entry; `citedBy` lists field, cell and text citations with field labels (`Armor › Thickness`), live cards only (a trashed card's citations disappear and return on restore); `usage` counts them; sample deletion removes sample sources and media rows without FK errors.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): sources and citations with a citation index`.

---

### Task 2: Rust media import, thumbnails and protocol

**Files:** `src-tauri/Cargo.toml` (+ `image`, `sha2`, `tauri-plugin-dialog`), `media.rs`, `lib.rs` (commands `media_import_path`, `media_import_bytes`, `media_list`, `media_remove`, `fs_write_bytes`, `export_path_override`; `register_uri_scheme_protocol("media", …)` with `Access-Control-Allow-Origin: *` so exports can draw images onto a canvas), `capabilities/default.json` (dialog save), package `@tauri-apps/plugin-dialog`.

**Interfaces — Produces:** commands return `MediaInfo { sha256, ext, mime, width, height, bytes, has_alpha }` (camelCase over IPC); errors are plain messages ("Not a supported image (JPEG, PNG, WebP or GIF)", "Larger than 100 MB", "The image file is damaged"). Protocol path `<ab>/<sha>.<ext>` or `thumbs/<sha>_<320|1600>.<jpg|png>`; anything with `..`, a drive or backslash → 404. `export_path_override` returns the `ARMORY_EXPORT_PATH` env value only when `ARMORY_LIBRARY_DIR` is also set (E2E).

- [ ] **Step 1: Failing Rust tests** (`cargo test`, temp dirs, fixture bytes generated in the test with `image`) — sniff by content (PNG bytes named `.jpg` still PNG; SVG text refused; 0-byte and truncated JPEG refused, no file left); path naming and dedupe (second import of same bytes writes nothing new); rotated (EXIF 6) JPEG reports swapped width/height and upright thumbs; 4000×3000 → 320 and 1600 longest side; 200×100 → no 1600 thumb (view falls back to original); PNG with alpha → `.png` thumbs, `has_alpha: true`; protocol path validator rejects `../x`, `C:/x`, `a\\b`.
- [ ] **Step 2–4:** FAIL → implement (decode with `image::ImageReader::with_guessed_format`, `apply_orientation`, `thumbnail`/`resize` with Lanczos3, writes via `tempfile`-style `.part` + `rename`; commands `async` so they run off the main thread) → PASS; `npm run typecheck`, unit suite unaffected.
- [ ] **Step 5: Commit** `feat(tauri): image import, thumbnails and media protocol`.

---

### Task 3: MediaStore, MediaRepo and covers

**Files:** `store.ts`, `node-media.ts` + `image-header.ts` (sizes from PNG/JPEG(SOF + EXIF orientation)/GIF/WebP headers; refuses others; copies original, writes no real thumbnails; `url()` → `file://` path), `tauri-media.ts` (invokes; `url()` via `convertFileSrc(rel, 'media')`), `media-repo.ts` (`repos.media`), `createRepositories(db, { media })`, `bootstrap` (accepts `media` in `Platform`; after start, `void repos.media.cleanup()`), `tests/helpers/test-db.ts` (NodeMediaStore in a temp dir), `LibraryRepo` items + `GraphRepo.describe` + `CardRepo.get` gain `cover: { thumb: string } | null`. Tests `tests/unit/repo/media-repo.test.ts`.

**Interfaces — Produces:**
- `interface MediaStore { importFile(path): Promise<MediaInfo>; importBytes(bytes: Uint8Array, nameHint?: string): Promise<MediaInfo>; url(sha256, ext, size: 'thumb'|'view'|'original', hasAlpha: boolean, width: number, height: number): string; listFiles(): Promise<{ sha256: string; ext: string }[]>; removeFile(sha256, ext): Promise<void> }`
- `type CardImage = { id: string; mediaId: string; caption: string; credit: string; date: FuzzyDate|null; license: string; licenseUrl: string; sourceId: string|null; width: number; height: number; thumb: string; view: string; original: string; isCover: boolean; annotated: boolean }`
- `MediaRepo.forCard(cardId)`, `add(cardId, { path } | { bytes, nameHint? }): Promise<CardImage>` (throws `MediaError('duplicate', 'Already in this gallery')`), `update(id, patch)`, `move(id, beforeId: string|null)`, `remove(id)`, `restore(id)`, `setCover(cardId, id|null)`, `annotation(id): Promise<AnnotationShape[]>`, `saveAnnotation(id, shapes)`, `cleanup(now?: Date): Promise<{ removed: number }>`.
- `SourceRepo.citedBy/usage` now include `'image'` uses (label = caption or `Image N`).

- [ ] **Step 1: Failing tests** — add from bytes and from a fixture path; first image becomes cover; order by `sort`, `move` before another and to the end; same bytes twice on one card → `MediaError` with "Already in this gallery"; same bytes on another card → one `media` row, two `card_media`; remove then re-add → same `card_media` id with caption/annotation kept, not cover; remove the cover → next image becomes cover; restore within session; an SVG/garbage/truncated file → refused, no `media` row, no file; `cleanup` purges `card_media` removed > 30 days ago and deletes unreferenced files + rows, keeps files of recently removed entries; `saveAnnotation` round-trips; library items and `describe` carry the cover thumb; source used only by an image has `usage` 1 and a `'image'` citedBy entry.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(core): media store, galleries and covers`.

---

### Task 4: Annotation shapes and linked labels

**Files:** `shapes.ts` (types exactly as P5§7.1 plus `id: string`, `color: 'gunmetal'|'alert'|'olive'|'signal'|'white'`, `width: 2|4|6`, `size: 'small'|'medium'|'large'`), `linked.ts`. Test `tests/unit/core/linked.test.ts`.

**Interfaces — Produces:**
- `linkTargets(type: CardType, data: CardData): LinkTarget[]` with `LinkTarget = { path: string; rowKey?: string; label: string }` — every scalar field (number, text, choice, date, range), every table cell (label `Armor › Hull upper front › Thickness`, using the row's first choice/text cell as its name), and computed fields/cells.
- `resolveLabel(type, data, text: LabelText, ctx: { choiceLabel(list, key): string; cardName(id): string }): { text: string; broken: boolean }` — values formatted like the card view (unit via existing format helpers in core/units; `~` for approx); prefix prepended; missing → `{ text: '—', broken: true }`.
- `annotationSvg(shapes, resolved: Map<string,{text;broken}>, w, h): string` (static SVG string used by the export and the thumbnail overlay).

- [ ] **Step 1: Failing tests** — samples' Tiger-like tank: targets include `Armor › Hull upper front › Thickness` and effective armor; resolving it gives `100 mm`, prefix `UFP ` → `UFP 100 mm`; after editing the cell value the next resolve shows the new value; after deleting the row → `—`, broken; cleared field → broken; computed effective armor resolves; choice and date fields resolve to labels/`Aug 1942`; `annotationSvg` contains each shape with escaped text and a broken label in the alert colour.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(core): annotation shapes and linked labels`.

---

### Task 5: Citations and sources UI

**Files:** `CiteButton.tsx`, `CitePopover.tsx`, `SourcePicker.tsx` (search + inline "New source"), `Markers.tsx`; wire into the field row renderer and `RowsField` cells (no Cite on computed); TipTap `citation` mark + "Cite" in `RichTextField` toolbar; `SourcesPage.tsx` (`/sources`), `SourcePage.tsx` (`/sources/:id`), sidebar `nav-sources`; quick search returns sources (`QuickResult` gains `kind: 'card'|'source'`). Test `tests/unit/ui/citations.test.tsx`, `tests/unit/ui/sources.test.tsx`.

- Test ids: `cite-<path>` (fields) / `cite-<rows>-<i>-<col>` (cells), `cite-popover`, `source-search`, `source-new`, `source-new-title`, `source-new-kind`, `cite-page`, `cite-timestamp`, `cite-note`, `cite-save`, `cite-remove-<n>`, markers `cite-marker` (text = number), `rich-cite`, `nav-sources`, `source-row-<id>`, `source-cited-by`, `source-delete`, `confirm-delete-source`.
- [ ] **Step 1: Failing tests** — cite the front armor cell to a new book with page 12 → marker `1` on that cell; hover/title shows "Jentz, Panzer Tracts 5-4, p. 12"; edit the thickness → marker still there; cite a second field → markers numbered 1, 2 in reading order; remove a citation in the popover; computed field has no Cite button; select text in History → Cite → marker in the text and the source page lists "in History"; Sources page search; source page lists cited-by; delete warns "Cited 2 times" and citations then show "(deleted source)"; Ctrl+K finds the source and opens its page.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): cite fields, cells and text; sources page`.

---

### Task 6: Gallery, viewer and covers UI

**Files:** `src/ui/services.tsx` (`PlatformServices = { onFileDrop?(cb: (paths: string[]) => void): () => void; saveFile(bytes: Uint8Array, defaultName: string): Promise<string|null> }`, default no-op; `App`/`AppProviders` accept `services`), `src/platform/tauri/services.ts` (webview `onDragDropEvent`, dialog save + `fs_write_bytes`, honours `export_path_override`), `main.tsx` wiring, `Gallery.tsx`, `Viewer.tsx`, `useImport.ts`; cover in `CardView` header, `GridView` tiles (`loading="lazy"`), graph `CardNode`. Test `tests/unit/ui/gallery.test.tsx`.

- Test ids: `gallery`, `gallery-add` (hidden `input[type=file][multiple]`, accept jpeg/png/webp/gif), `gallery-thumb-<id>` (`data-cover`, `data-annotated`), `gallery-drop` overlay, `import-status` (per file: importing / refused with reason), `viewer`, `viewer-caption`, `viewer-credit`, `viewer-date`, `viewer-license`, `viewer-license-url`, `viewer-source`, `viewer-cover`, `viewer-remove`, `viewer-annotate`, `viewer-prev`, `viewer-next`, `card-cover`, `tile-cover-<cardId>`.
- Paste: `paste` listener on the card page ignoring events inside inputs/contenteditable; image items → `media.add(bytes)`. Reorder: pointer-down on a thumb, move past half a neighbour, drop → `move`.
- [ ] **Step 1: Failing tests** — upload two fixture files via the input → two thumbs, first has `data-cover="true"`; pasting a fixture image adds it; pasting the same again shows "Already in this gallery"; an SVG upload lists "Not a supported image…" and adds nothing; a fake `services.onFileDrop` delivering a path imports it; reorder by pointer events changes order (and persists); viewer edits caption/credit/date/licence/source and they persist; an image whose source was deleted shows "(deleted source)"; set another cover → library tile and card header show it; remove with Undo restores; empty strip text.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): image galleries, viewer and covers`.

---

### Task 7: Annotation editor

**Files:** `AnnotationEditor.tsx` (overlay from `viewer-annotate`), `ShapeLayer.tsx` (SVG over the `view` image, viewBox = original width/height so coordinates are original pixels), `exportPng.ts` (load original with `crossOrigin='anonymous'`, canvas at original size — scaled down to fit 16,384 px / 268 MP with a note — draw image then `annotationSvg` as an image, `toBlob('image/png')`, `services.saveFile`). Gallery thumbs overlay `annotationSvg` when annotated. Test `tests/unit/ui/annotation.test.tsx`.

- Test ids: `annot-editor`, tools `annot-tool-select|zone|outline|arrow|number|label`, `annot-canvas` (the SVG; pointer events in viewBox coordinates via `getScreenCTM` with a jsdom fallback of identity), shapes `annot-shape-<id>` (`data-type`), panel `annot-color-<c>`, `annot-width-<w>`, `annot-text-mode` (free|linked), `annot-text`, `annot-link` (select of `linkTargets`), `annot-prefix`, `annot-undo`, `annot-redo`, `annot-delete`, `annot-export`, `annot-done`, `annot-scaled-note`.
- Undo/redo: history of shape arrays, 50 steps; Ctrl+Z/Ctrl+Y; Del deletes the selection.
- Autosave via the Phase 4 pattern (`useCanvas`-style hook: 600 ms debounce, `pendingSaves.onFlush`, save on unmount).
- [ ] **Step 1: Failing tests** — draw a zone (pointer down/move/up) → `annot-shape-*` with `data-type="zone"`; set its label to linked "Armor › Hull upper front › Thickness" with prefix `UFP ` → text `UFP 100 mm`; close, edit that armor cell on the card, reopen → `UFP 120 mm`; delete the row → label "—" with class `broken`; arrow, number (auto 1, 2), free label; undo removes the last shape, redo restores; Del removes the selected shape; `pendingSaves.flush()` right after drawing persists the shape (Review Focus 5); export calls `services.saveFile` with a PNG-named default (canvas stubbed in jsdom; real drawing checked in E2E); annotated thumbnail has `data-annotated="true"`.
- [ ] **Step 2–4:** FAIL → implement → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(ui): annotation editor with linked labels and PNG export`.

---

### Task 8: End-to-end

**Files:** `tests/e2e/phase5.spec.ts`; `tests/e2e/app.ts` gains an option to set `ARMORY_EXPORT_PATH`.

- [ ] **Step 1: Specs** — (a) new tank "Test Tiger" with an armor row "Hull upper front" 100 mm; add a fixture JPEG via the file input and a PNG via a synthetic paste (clipboard `DataTransfer` dispatched in the page); first is cover and shows on its library tile; annotate the JPEG: zone + linked label → "UFP 100 mm"; change thickness to 110 → label "UFP 110 mm"; export PNG to the override path and check the file exists with PNG magic bytes; cite the armor cell and a History sentence to a new book; restart immediately after the last drawing; everything is still there; the source page lists 2 citations. (b) dropping an SVG via the input shows the refusal and nothing is added.
- [ ] **Step 2: Run** `npm run test:e2e` — all pass.
- [ ] **Step 3: Commit** `test(e2e): Phase 5 media, annotation and citations`.

---

### Task 9: Review, changelog, tag, push

- [ ] Final whole-branch review; fix Critical/Important with failing tests first.
- [ ] `CHANGELOG.md` `## [0.5.0] - Phase 5: Media, annotation, sources and citations`; README status line.
- [ ] Verify typecheck, lint, unit, cargo, E2E; commit; tag `v0.5.0-phase5`; push with tags.
