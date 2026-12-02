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
