import { MEDIA_ERRORS, type MediaExt } from '../../core/media/store';

export type ImageHeader = { ext: MediaExt; mime: string; width: number; height: number; hasAlpha: boolean };

class HeaderError extends Error {}
const fail = (msg: string): never => {
  throw new HeaderError(msg);
};

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u24le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
const u32le = (b: Uint8Array, i: number) => b[i]! + (b[i + 1]! << 8) + (b[i + 2]! << 16) + ((b[i + 3]! << 24) >>> 0);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

function lastIndexOfPair(b: Uint8Array, x: number, y: number): number {
  for (let i = b.length - 2; i >= 0; i--) if (b[i] === x && b[i + 1] === y) return i;
  return -1;
}

/** EXIF orientation from an APP1 segment body, or 1. */
function exifOrientation(b: Uint8Array, start: number, end: number): number {
  if (ascii(b, start, 6) !== 'Exif\0\0') return 1;
  const t = start + 6;
  const le = ascii(b, t, 2) === 'II';
  const r16 = (i: number) => (le ? u16le(b, i) : u16be(b, i));
  const r32 = (i: number) => (le ? u32le(b, i) : u32be(b, i));
  const ifd = t + r32(t + 4);
  if (ifd + 2 > end) return 1;
  const n = r16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > end) break;
    if (r16(e) === 0x0112) return r16(e + 8);
  }
  return 1;
}

function jpeg(b: Uint8Array): ImageHeader {
  let i = 2;
  let size: { w: number; h: number } | null = null;
  let orientation = 1;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) fail(MEDIA_ERRORS.damaged);
    const marker = b[i + 1]!;
    const len = u16be(b, i + 2);
    if (marker === 0xda) break;
    if (marker === 0xe1) orientation = exifOrientation(b, i + 4, Math.min(b.length, i + 2 + len));
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && i + 9 <= b.length) {
      size = { h: u16be(b, i + 5), w: u16be(b, i + 7) };
    }
    i += 2 + len;
  }
  const sos = lastIndexOfPair(b, 0xff, 0xda);
  const eoi = lastIndexOfPair(b, 0xff, 0xd9);
  if (!size || sos < 0 || eoi < sos) return fail(MEDIA_ERRORS.damaged);
  const turned = orientation >= 5 && orientation <= 8;
  return { ext: 'jpg', mime: 'image/jpeg', width: turned ? size.h : size.w, height: turned ? size.w : size.h, hasAlpha: false };
}

function png(b: Uint8Array): ImageHeader {
  if (b.length < 33 + 12 || ascii(b, 12, 4) !== 'IHDR' || ascii(b, b.length - 8, 4) !== 'IEND') return fail(MEDIA_ERRORS.damaged);
  const colorType = b[25]!;
  return { ext: 'png', mime: 'image/png', width: u32be(b, 16), height: u32be(b, 20), hasAlpha: colorType === 4 || colorType === 6 };
}

function gif(b: Uint8Array): ImageHeader {
  if (b.length < 14 || b[b.length - 1] !== 0x3b) return fail(MEDIA_ERRORS.damaged);
  return { ext: 'gif', mime: 'image/gif', width: u16le(b, 6), height: u16le(b, 8), hasAlpha: false };
}

function webp(b: Uint8Array): ImageHeader {
  if (u32le(b, 4) + 8 > b.length || b.length < 30) return fail(MEDIA_ERRORS.damaged);
  const kind = ascii(b, 12, 4);
  const out = (width: number, height: number, hasAlpha: boolean): ImageHeader => ({ ext: 'webp', mime: 'image/webp', width, height, hasAlpha });
  if (kind === 'VP8 ') return out(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff, false);
  if (kind === 'VP8L') {
    const bits = u32le(b, 21);
    return out((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1, Boolean((bits >> 28) & 1));
  }
  if (kind === 'VP8X') return out(u24le(b, 24) + 1, u24le(b, 27) + 1, Boolean(b[20]! & 0x10));
  return fail(MEDIA_ERRORS.damaged);
}

/**
 * Format and upright size from the file's own bytes (names are never trusted). Throws with the
 * same messages as the app's importer for unsupported or cut-off files.
 */
export function readImageHeader(b: Uint8Array): ImageHeader {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
  if (b.length >= 8 && u32be(b, 0) === 0x89504e47 && u32be(b, 4) === 0x0d0a1a0a) return png(b);
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return gif(b);
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webp(b);
  return fail(MEDIA_ERRORS.format);
}
