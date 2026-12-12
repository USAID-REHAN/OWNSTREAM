// Draws the app and tray icons and writes them to assets/. Run with: npm run icons -w apps/host
// The pictures are simple shapes, so they are calculated here instead of kept in a drawing program.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const TEAL = [0x22, 0xd3, 0xc5];
const DARK = [0x10, 0x14, 0x1f];
const GREY = [0x8b, 0x96, 0xb3];
const GREEN = [0x4a, 0xde, 0x80];
/** Each pixel is the average of this many points in both directions, which makes the edges smooth. */
const SAMPLES = 6;

// ---- Shapes, in a square that goes from 0 to 1 ------------------------------------------------------

const roundedBox = (x0, y0, x1, y1, r) => (x, y) => {
  const dx = Math.max(x0 + r - x, x - (x1 - r), 0);
  const dy = Math.max(y0 + r - y, y - (y1 - r), 0);
  return x >= x0 && x <= x1 && y >= y0 && y <= y1 && dx * dx + dy * dy <= r * r;
};
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
/** A play sign that points to the right. */
const triangle = (x0, y0, x1, y1) => (x, y) => {
  const middle = (y0 + y1) / 2;
  return x >= x0 && x <= x1 && Math.abs(y - middle) <= ((y1 - y0) / 2) * ((x1 - x) / (x1 - x0));
};

/** Layers from back to front. Small pictures get thicker shapes, so they stay readable in the tray. */
function layers(state, small) {
  const back = state === 'paused' ? GREY : TEAL;
  const screen = small ? roundedBox(0.14, 0.2, 0.86, 0.68, 0.07) : roundedBox(0.19, 0.23, 0.81, 0.65, 0.06);
  const sign =
    state === 'paused'
      ? [roundedBox(0.37, 0.32, 0.46, 0.56, 0.01), roundedBox(0.54, 0.32, 0.63, 0.56, 0.01)]
      : [small ? triangle(0.39, 0.28, 0.67, 0.6) : triangle(0.425, 0.325, 0.615, 0.555)];
  return [
    { color: back, shape: roundedBox(0.02, 0.02, 0.98, 0.98, 0.22) },
    { color: DARK, shape: screen },
    { color: DARK, shape: roundedBox(0.45, 0.62, 0.55, 0.76, 0.005) },
    { color: DARK, shape: roundedBox(0.32, small ? 0.75 : 0.735, 0.68, small ? 0.84 : 0.795, 0.03) },
    ...sign.map((shape) => ({ color: back, shape })),
    ...(state === 'active'
      ? [
          { color: DARK, shape: circle(0.77, 0.77, 0.23) },
          { color: GREEN, shape: circle(0.77, 0.77, 0.17) },
        ]
      : []),
  ];
}

/** Returns size * size pixels as red, green, blue, alpha. */
function draw(size, state) {
  const shapes = layers(state, size <= 48);
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let covered = 0;
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (px + (sx + 0.5) / SAMPLES) / size;
          const y = (py + (sy + 0.5) / SAMPLES) / size;
          const top = shapes.findLast((layer) => layer.shape(x, y));
          if (!top) continue;
          covered += 1;
          top.color.forEach((value, i) => (sum[i] += value));
        }
      }
      const at = (py * size + px) * 4;
      if (covered > 0) sum.forEach((value, i) => (pixels[at + i] = Math.round(value / covered)));
      pixels[at + 3] = Math.round((covered / SAMPLES ** 2) * 255);
    }
  }
  return pixels;
}

// ---- File formats -------------------------------------------------------------------------------------

function png(size, pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Small icons are stored as plain bitmaps, because some parts of Windows cannot read PNG at those sizes. */
function bitmap(size, pixels) {
  const maskRow = Math.ceil(size / 32) * 4;
  const out = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  out.writeUInt32LE(size * size * 4, 20);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = ((size - 1 - y) * size + x) * 4;
      const to = 40 + (y * size + x) * 4;
      out.set([pixels[from + 2], pixels[from + 1], pixels[from], pixels[from + 3]], to);
    }
  }
  return out;
}

function ico(sizes, state) {
  const images = sizes.map((size) => {
    const pixels = draw(size, state);
    return { size, data: size >= 128 ? png(size, pixels) : bitmap(size, pixels) };
  });
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    head[at] = size % 256;
    head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
await mkdir(assets, { recursive: true });
const traySizes = [16, 20, 24, 32, 40, 48];
const files = {
  'icon.ico': ico([16, 24, 32, 48, 64, 128, 256], 'normal'),
  'icon.png': png(256, draw(256, 'normal')),
  'tray.ico': ico(traySizes, 'normal'),
  'tray-active.ico': ico(traySizes, 'active'),
  'tray-paused.ico': ico(traySizes, 'paused'),
};
for (const [name, data] of Object.entries(files)) await writeFile(assets + name, data);
console.log(`Wrote ${Object.keys(files).join(', ')}`);
