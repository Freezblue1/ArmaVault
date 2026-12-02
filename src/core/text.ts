/**
 * Normalizes text for case- and accent-insensitive matching: decomposes, strips
 * combining marks, lowercases (all scripts), collapses whitespace and trims.
 * Needed because SQLite's LIKE only folds ASCII.
 */
export function foldText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase('und')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Turns a label into a snake_case key: "Škoda Works" → "skoda_works". */
export function slug(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
