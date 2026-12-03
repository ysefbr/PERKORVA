import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * Pass images (plan §18.9). Apple requires `icon.png`; `logo.png` is shown on the front. Real artwork
 * arrives with the product name and brand (DEC-24): put `icon.png`, `icon@2x.png`, `icon@3x.png`,
 * `logo.png`, `logo@2x.png`, `logo@3x.png` in `WALLET_ASSETS_DIR`. Until then a neutral placeholder
 * is drawn here (a stamp disc on the platform colour), so no binary artwork lives in the repository.
 */
const SIZES = {
  'icon.png': [29, 29],
  'icon@2x.png': [58, 58],
  'icon@3x.png': [87, 87],
  'logo.png': [50, 50],
  'logo@2x.png': [100, 100],
  'logo@3x.png': [150, 150],
} as const;
export type PassImageName = keyof typeof SIZES;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** RGBA PNG from a per-pixel function. */
export function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), row + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const PLATFORM: [number, number, number] = [0x0f, 0x76, 0x6e]; // teal-700, the neutral platform colour

/** Rounded square in the platform colour with a white ring (a loyalty stamp). */
function placeholder(size: number, transparentBackground: boolean): Buffer {
  const c = (size - 1) / 2;
  return png(size, size, (x, y) => {
    const d = Math.hypot(x - c, y - c) / (size / 2);
    const inSquare = Math.max(Math.abs(x - c), Math.abs(y - c)) <= size / 2 - 0.5;
    if (d > 0.5 && d < 0.72) return [255, 255, 255, 255];
    if (transparentBackground) return d <= 0.5 ? [...PLATFORM, 255] : [0, 0, 0, 0];
    return inSquare ? [...PLATFORM, 255] : [0, 0, 0, 0];
  });
}

let cache: Record<PassImageName, Buffer> | null = null;

export function passImages(assetsDir?: string): Record<PassImageName, Buffer> {
  if (cache && !assetsDir) return cache;
  const out = {} as Record<PassImageName, Buffer>;
  for (const [name, [w]] of Object.entries(SIZES) as [PassImageName, readonly [number, number]][]) {
    const file = assetsDir ? join(assetsDir, name) : null;
    out[name] = file && existsSync(file) ? readFileSync(file) : placeholder(w, name.startsWith('logo'));
  }
  if (!assetsDir) cache = out;
  return out;
}
