import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A real, decodable PNG. `seed` changes the pixels (and so the hash). */
export function pngBytes(w: number, h: number, opts: { alpha?: boolean; seed?: number } = {}): Uint8Array {
  const channels = opts.alpha ? 4 : 3;
  const raw = Buffer.alloc((w * channels + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * channels + 1);
    for (let x = 0; x < w; x++) {
      const p = row + 1 + x * channels;
      raw[p] = (x + (opts.seed ?? 0)) & 0xff;
      raw[p + 1] = y & 0xff;
      raw[p + 2] = 90;
      if (opts.alpha) raw[p + 3] = x < w / 2 ? 0 : 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = opts.alpha ? 6 : 2;
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array()),
  ]));
}

/** A JPEG-shaped file (markers and frame header only), enough for header parsing. */
export function jpegBytes(w: number, h: number, opts: { orientation?: number; seed?: number } = {}): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  if (opts.orientation) {
    const tiff = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, opts.orientation, 0, 0, 0, 0, 0, 0, 0];
    const app1 = [...Buffer.from('Exif\0\0', 'binary'), ...tiff];
    parts.push(0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 0xff, ...app1);
  }
  parts.push(0xff, 0xc0, 0, 17, 8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  parts.push(0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0);
  parts.push(opts.seed ?? 7, 0x12, 0x34, 0x56);
  parts.push(0xff, 0xd9);
  return new Uint8Array(parts);
}

export const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
