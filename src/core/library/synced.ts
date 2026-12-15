/**
 * Cloud-synced folders (OneDrive, Dropbox, Google Drive, iCloud Drive), by folder name. Mirrors
 * `is_synced_folder` in library.rs, which also checks the OneDrive environment variables.
 */
export function isSyncedPath(path: string): boolean {
  return path.split(/[\\/]+/).map((p) => p.toLowerCase()).some((p) =>
    p.startsWith('onedrive') || p === 'dropbox' || p.startsWith('dropbox (') || p === 'google drive' || p === 'my drive'
    || p === 'icloud drive' || p === 'iclouddrive');
}
