// Draws the logo (a ring of ice and ember light around a PC fan) for the app, the tray, the website and the setup.
// Run with: npm run icons -w apps/host
// The pictures are simple shapes, so they are calculated here instead of kept in a drawing program.
import { writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';

// The colours of the theme Ice and ember (packages/look/src/themes.ts): the first one is AI mode, the second Play mode.
const ICE = [0x4d, 0x8d, 0xff];
const EMBER = [0xff, 0x5a, 0x2e];
const WHITE = [0xff, 0xff, 0xff];
const GREY = [0x9a, 0xa3, 0xb8];
const GREEN = [0x4a, 0xde, 0x80];
const TILE_TOP = [0x1b, 0x26, 0x48];
const TILE_BOTTOM = [0x07, 0x09, 0x0f];
/** Each pixel is the average of this many points in both directions, which makes the edges smooth. */
const SAMPLES = 6;

// ---- The picture, in a square that goes from 0 to 1 -------------------------------------------------

const clamp = (value) => Math.min(Math.max(value, 0), 1);
const smooth = (from, to, value) => {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const add = (a, b, t) => a.map((value, i) => Math.min(value + b[i] * t, 255));

/** How far a point is outside (above 0) or inside (below 0) the tile with its round corners. */
function tileEdge(x, y) {
  const round = 0.22;
  const dx = Math.abs(x - 0.5) - (0.48 - round);
  const dy = Math.abs(y - 0.5) - (0.48 - round);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - round;
}

/** Ice at the top left, ember at the bottom right and white where the two meet. */
function light(x, y, state) {
  if (state === 'paused') return GREY;
  const across = (x - 0.5 + (y - 0.5)) / 0.48;
  return across < 0 ? mix(WHITE, ICE, smooth(0.02, 0.5, -across)) : mix(WHITE, EMBER, smooth(0.02, 0.5, across));
}

/** The blades of a PC fan inside the ring. They catch the light of the ring. */
function fan(color, x, y, far, state) {
  const hub = 0.07;
  if (far > 0.264) return color;
  if (far < hub) return mix(TILE_TOP, light(x, y, state), far > hub - 0.014 ? 0.75 : 0.12);
  const turn = (Math.atan2(y - 0.5, x - 0.5) / (2 * Math.PI)) * 7 + far * 6.6;
  const along = turn - Math.floor(turn);
  if (along > 0.74 || far < hub + 0.012) return color;
  const shine = 0.14 + 0.5 * (along / 0.74) ** 2 * smooth(hub, 0.26, far) + 0.12 * smooth(0.14, 0.26, far);
  return mix(TILE_TOP, light(x, y, state), shine);
}

/** The colour of one point, or null outside the tile. Small pictures get a thicker ring and no fan, so they stay readable. */
function point(x, y, detailed, state) {
  const edge = tileEdge(x, y);
  if (edge > 0) return null;
  const paused = state === 'paused';
  const radius = detailed ? 0.342 : paused ? 0.37 : 0.315;
  const half = detailed ? 0.04 : paused ? 0.045 : 0.085;
  const far = Math.hypot(x - 0.5, y - 0.5);
  const fromRing = Math.abs(far - radius) - half;
  const glow = light(x, y, state);

  let color = mix(TILE_TOP, TILE_BOTTOM, smooth(0, 0.85, y));
  if (edge > -0.012 && detailed) color = add(color, glow, 0.22);
  if (detailed) color = fan(color, x, y, far, state);
  if (detailed) color = add(color, glow, 0.5 * Math.exp(-Math.max(fromRing, 0) / 0.04));
  // The middle of the ring is almost white, like a tube that gives light.
  if (fromRing <= 0) color = detailed ? mix(glow, WHITE, 0.72 * clamp(-fromRing / half) ** 1.5) : glow;

  if (paused) {
    const bar = Math.abs(Math.abs(x - 0.5) - 0.125) < 0.0625 && Math.abs(y - 0.5) < 0.1875;
    if (bar) color = WHITE;
  }
  if (state === 'active') {
    const fromDot = Math.hypot(x - 0.77, y - 0.77);
    if (fromDot < 0.23) color = fromDot < 0.17 ? GREEN : TILE_BOTTOM;
  }
  return color;
}

/** Returns size * size pixels as red, green, blue, alpha. */
function draw(size, state, detailed = size >= 48) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let covered = 0;
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const color = point((px + (sx + 0.5) / SAMPLES) / size, (py + (sy + 0.5) / SAMPLES) / size, detailed, state);
          if (!color) continue;
          covered += 1;
          color.forEach((value, i) => (sum[i] += value));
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

/** The setup needs plain pictures without transparency, stored from the bottom up: the logo on a background. */
function setupPicture(width, height, logo, background) {
  const pixels = draw(logo.size, 'normal', true);
  const stride = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + stride * height);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let color = background(x / width, y / height);
      const [lx, ly] = [x - logo.left, y - logo.top];
      if (lx >= 0 && lx < logo.size && ly >= 0 && ly < logo.size) {
        const from = (ly * logo.size + lx) * 4;
        color = mix(color, [...pixels.subarray(from, from + 3)], pixels[from + 3] / 255);
      }
      const [red, green, blue] = color.map(Math.round);
      out.set([blue, green, red], 54 + (height - 1 - y) * stride + x * 3);
    }
  }
  return out;
}

/** Dark, with a little ice at the top left and ember at the right. */
function sidebar(x, y) {
  const ice = Math.exp(-18 * ((x - 0.24) ** 2 + (y - 0.18) ** 2));
  const ember = Math.exp(-22 * ((x - 0.98) ** 2 + (y - 0.72) ** 2));
  return [9 + 10 * ice + 31 * ember, 13 + 24 * ice + 9 * ember, 22 + 54 * ice + 5 * ember];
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

const traySizes = [16, 20, 24, 32, 40, 48];
const files = {
  'assets/icon.ico': ico([16, 24, 32, 48, 64, 128, 256], 'normal'),
  'assets/icon.png': png(256, draw(256, 'normal')),
  // The logo next to the name, in the app, on the website and in the README.
  'assets/logo.png': png(128, draw(128, 'normal')),
  'assets/tray.ico': ico(traySizes, 'normal'),
  'assets/tray-active.ico': ico(traySizes, 'active'),
  'assets/tray-paused.ico': ico(traySizes, 'paused'),
  'installer/sidebar.bmp': setupPicture(164, 314, { size: 110, left: 27, top: 73 }, sidebar),
  'installer/header.bmp': setupPicture(150, 57, { size: 45, left: 97, top: 6 }, () => WHITE),
  '../web/public/favicon.ico': ico([16, 32, 48], 'normal'),
};
for (const [name, data] of Object.entries(files)) await writeFile(new URL(`../${name}`, import.meta.url), data);
console.log(`Wrote ${Object.keys(files).join(', ')}`);
