/** Where image files live; the core only talks to this interface (Phase 5 design §6.1). */

export type MediaExt = 'jpg' | 'png' | 'webp' | 'gif';
export type MediaInfo = {
  sha256: string; ext: MediaExt; mime: string; width: number; height: number; bytes: number; hasAlpha: boolean;
};
export type MediaSize = 'thumb' | 'view' | 'original';

export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
export const THUMB_PX = { thumb: 320, view: 1600 } as const;

export const MEDIA_ERRORS = {
  format: 'Not a supported image (JPEG, PNG, WebP or GIF)',
  size: 'Larger than 100 MB',
  damaged: 'The image file is damaged',
} as const;

export interface MediaStore {
  importFile(path: string): Promise<MediaInfo>;
  importBytes(bytes: Uint8Array, nameHint?: string): Promise<MediaInfo>;
  url(sha256: string, ext: string, size: MediaSize, hasAlpha: boolean, width: number, height: number): string;
  listFiles(): Promise<{ sha256: string; ext: string }[]>;
  removeFile(sha256: string, ext: string): Promise<void>;
}

/**
 * Path of a file inside the media folder. A thumbnail exists only when the upright image is larger
 * than its size (originals are never upscaled), otherwise the original serves.
 */
export function mediaRelPath(sha256: string, ext: string, size: MediaSize, hasAlpha: boolean, width: number, height: number): string {
  if (size !== 'original') {
    const px = THUMB_PX[size];
    if (Math.max(width, height) > px) return `thumbs/${sha256}_${px}.${hasAlpha ? 'png' : 'jpg'}`;
  }
  return `${sha256.slice(0, 2)}/${sha256}.${ext}`;
}

/** For platforms without image storage (and tests that never touch images). */
export const NO_MEDIA: MediaStore = {
  importFile: () => Promise.reject(new Error('Images are not available here')),
  importBytes: () => Promise.reject(new Error('Images are not available here')),
  url: () => '',
  listFiles: () => Promise.resolve([]),
  removeFile: () => Promise.resolve(),
};
