// Generates the website and Windows icons from the supplied Ownstream artwork.
// Run with: npm run icons -w apps/host
import { readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';

const image = PNG.sync.read(await readFile(new URL('./ownstream-logo.png', import.meta.url)));
const clamp = (value) => Math.max(0, Math.min(1, value));

function artworkBounds() {
  let left = image.width;
  let top = image.height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      // Barely visible pixels outside the mark should not determine its size.
      if (image.data[(y * image.width + x) * 4 + 3] < 8) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (left >= right || top >= bottom) throw new Error('The logo contains no visible artwork.');
  const side = Math.max(right - left, bottom - top);
  return { x: (left + right - side) / 2, y: (top + bottom - side) / 2, side };
}

const bounds = artworkBounds();

/** Average the source area represented by each destination pixel, weighting colours by alpha. */
function renderMark(size, scale) {
  const pixels = Buffer.alloc(size * size * 4);
  const step = bounds.side / (size * scale);
  const padding = size * (1 - scale) / 2;
  for (let y = 0; y < size; y++) {
    const y0 = bounds.y + (y - padding) * step;
    const y1 = y0 + step;
    for (let x = 0; x < size; x++) {
      const x0 = bounds.x + (x - padding) * step;
      const x1 = x0 + step;
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let row = Math.max(0, Math.floor(y0)); row < Math.min(image.height, Math.ceil(y1)); row++) {
        const height = Math.min(row + 1, y1) - Math.max(row, y0);
        for (let col = Math.max(0, Math.floor(x0)); col < Math.min(image.width, Math.ceil(x1)); col++) {
          const width = Math.min(col + 1, x1) - Math.max(col, x0);
          const source = (row * image.width + col) * 4;
          const weight = width * height * image.data[source + 3];
          alpha += weight;
          red += image.data[source] * weight;
          green += image.data[source + 1] * weight;
          blue += image.data[source + 2] * weight;
        }
      }
      if (!alpha) continue;
      pixels.set([
        Math.round(red / alpha),
        Math.round(green / alpha),
        Math.round(blue / alpha),
        Math.round(alpha / (step * step)),
      ], (y * size + x) * 4);
    }
  }
  return pixels;
}

/** Blend one colour over a pixel, retaining transparency at the edge of the tile. */
function overlay(pixels, at, color, alpha) {
  if (!alpha) return;
  const behind = (pixels[at + 3] / 255) * (1 - alpha);
  const total = alpha + behind;
  for (let channel = 0; channel < 3; channel++) {
    pixels[at + channel] = Math.round((color[channel] * alpha + pixels[at + channel] * behind) / total);
  }
  pixels[at + 3] = Math.round(total * 255);
}

function draw(size, state) {
  const mark = renderMark(size, state === 'normal' ? 0.76 : 0.70);
  const pixels = Buffer.alloc(mark.length);
  for (let y = 0; y < size; y++) {
    const py = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const dx = Math.abs(px - 0.5) - 0.27;
      const dy = Math.abs(py - 0.5) - 0.27;
      const edge = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - 0.21;
      const at = (y * size + x) * 4;
      overlay(pixels, at, [22 - 14 * py, 33 - 23 * py, 55 - 36 * py], clamp(0.5 - edge * size));
      overlay(pixels, at, mark.subarray(at, at + 3), mark[at + 3] / 255);
      if (state === 'normal') continue;
      const badgeX = px - 0.78;
      const badgeY = py - 0.78;
      const distance = Math.hypot(badgeX, badgeY);
      overlay(pixels, at, [9, 13, 22], clamp(0.5 + (0.215 - distance) * size));
      const badge = state === 'active' ? [74, 222, 128] : [255, 196, 97];
      overlay(pixels, at, badge, clamp(0.5 + (0.163 - distance) * size));
      if (state === 'paused') {
        const bar = Math.max(Math.abs(Math.abs(badgeX) - 0.045) - 0.023, Math.abs(badgeY) - 0.076);
        overlay(pixels, at, [20, 16, 11], clamp(0.5 - bar * size));
      }
    }
  }
  return pixels;
}

function encodePng(size, pixels) {
  return PNG.sync.write({ width: size, height: size, data: pixels });
}

/** NSIS uses opaque, bottom-up 24-bit BMPs for its welcome sidebar and page header. */
function installerBitmap(width, height, markSize, markLeft, markTop, background) {
  const mark = renderMark(markSize, 0.94);
  const stride = Math.ceil((width * 3) / 4) * 4;
  const bitmap = Buffer.alloc(54 + stride * height);
  bitmap.write('BM', 0, 'ascii');
  bitmap.writeUInt32LE(bitmap.length, 2);
  bitmap.writeUInt32LE(54, 10);
  bitmap.writeUInt32LE(40, 14);
  bitmap.writeInt32LE(width, 18);
  bitmap.writeInt32LE(height, 22);
  bitmap.writeUInt16LE(1, 26);
  bitmap.writeUInt16LE(24, 28);
  bitmap.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = background(x / width, y / height);
      const localX = x - markLeft;
      const localY = y - markTop;
      if (localX >= 0 && localX < markSize && localY >= 0 && localY < markSize) {
        const sample = (localY * markSize + localX) * 4;
        const alpha = mark[sample + 3] / 255;
        for (let channel = 0; channel < 3; channel++) {
          color[channel] = color[channel] * (1 - alpha) + mark[sample + channel] * alpha;
        }
      }
      const at = 54 + (height - 1 - y) * stride + x * 3;
      bitmap.set([Math.round(color[2]), Math.round(color[1]), Math.round(color[0])], at);
    }
  }
  return bitmap;
}

function sidebarBackground(x, y) {
  const blue = Math.exp(-18 * ((x - 0.24) ** 2 + (y - 0.18) ** 2));
  const warm = Math.exp(-22 * ((x - 0.98) ** 2 + (y - 0.72) ** 2));
  return [9 + 10 * blue + 31 * warm, 13 + 24 * blue + 9 * warm, 22 + 54 * blue + 5 * warm];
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
    return { size, data: size >= 128 ? encodePng(size, pixels) : bitmap(size, pixels) };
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

const assets = new URL('../assets/', import.meta.url);
const traySizes = [16, 20, 24, 32, 40, 48];

await Promise.all([
  writeFile(new URL('logo.png', assets), encodePng(128, renderMark(128, 0.94))),
  writeFile(new URL('icon.png', assets), encodePng(256, draw(256, 'normal'))),
  writeFile(new URL('icon.ico', assets), ico([16, 24, 32, 48, 64, 128, 256], 'normal')),
  writeFile(new URL('tray.ico', assets), ico(traySizes, 'normal')),
  writeFile(new URL('tray-active.ico', assets), ico(traySizes, 'active')),
  writeFile(new URL('tray-paused.ico', assets), ico(traySizes, 'paused')),
  writeFile(new URL('../../web/public/favicon.ico', import.meta.url), ico([16, 32, 48], 'normal')),
  writeFile(new URL('../installer/sidebar.bmp', import.meta.url), installerBitmap(164, 314, 110, 27, 73, sidebarBackground)),
  writeFile(new URL('../installer/header.bmp', import.meta.url), installerBitmap(150, 57, 37, 100, 10, () => [255, 255, 255])),
]);
console.log('Wrote Ownstream logo, app, tray, favicon and installer images.');
