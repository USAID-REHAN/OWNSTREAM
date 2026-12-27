// Bundles the host app into dist/. Everything except Electron and koffi ends up inside the bundles,
// so the packaged app does not need a node_modules folder for them.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const common = {
  bundle: true,
  absWorkingDir: here('.'),
  alias: {
    '@ownstream/shared': here('../../packages/shared/src/index.ts'),
    '@ownstream/look/stage': here('../../packages/look/src/scene/stage.ts'),
    '@ownstream/look/look.css': here('../../packages/look/src/look.css'),
    '@ownstream/look': here('../../packages/look/src/index.ts'),
  },
  logLevel: 'warning',
  sourcemap: 'linked',
  target: 'es2023',
};

const node = {
  ...common,
  platform: 'node',
  format: 'cjs',
  // bufferutil and utf-8-validate are optional speed-ups of the WebSocket library; it works without them.
  external: ['electron', 'koffi', 'bufferutil', 'utf-8-validate'],
};

await rm(here('dist'), { recursive: true, force: true });
await mkdir(here('dist/renderer'), { recursive: true });
await mkdir(here('dist/stream'), { recursive: true });
await mkdir(here('dist/lock'), { recursive: true });

await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js' }),
  build({ ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js' }),
  build({ ...node, entryPoints: ['src/headless.ts'], outfile: 'dist/headless.js' }),
  build({ ...node, entryPoints: ['src/headless-stream.ts'], outfile: 'dist/headless-stream.js' }),
  build({ ...node, entryPoints: ['src/headless-game.ts'], outfile: 'dist/headless-game.js' }),
  // The 3D scene makes this file big, so it is minified; the app reads it from the disk.
  build({ ...common, platform: 'browser', format: 'iife', minify: true, entryPoints: ['src/renderer/renderer.ts'], outfile: 'dist/renderer/renderer.js' }),
  // The page loads nothing from the internet, so the font comes with the app.
  build({ ...common, entryPoints: ['src/renderer/styles.css'], outfile: 'dist/renderer/styles.css', loader: { '.woff2': 'file' }, assetNames: '[name]' }),
  build({ ...node, entryPoints: ['src/stream/stream-preload.ts'], outfile: 'dist/stream/stream-preload.js' }),
  build({ ...common, platform: 'browser', format: 'iife', entryPoints: ['src/stream/stream-window.ts'], outfile: 'dist/stream/stream-window.js' }),
  build({ ...node, entryPoints: ['src/lock/guard.ts'], outfile: 'dist/lock/guard.js' }),
  build({ ...node, entryPoints: ['src/lock/lock-preload.ts'], outfile: 'dist/lock/lock-preload.js' }),
  build({ ...common, platform: 'browser', format: 'iife', entryPoints: ['src/lock/lock.ts'], outfile: 'dist/lock/lock.js' }),
  build({ ...common, entryPoints: ['src/lock/lock.css'], outfile: 'dist/lock/lock.css', loader: { '.woff2': 'file' }, assetNames: '[name]' }),
  cp(here('src/lock/lock.html'), here('dist/lock/lock.html')),
  cp(here('src/stream/stream.html'), here('dist/stream/stream.html')),
  cp(here('src/renderer/index.html'), here('dist/renderer/index.html')),
  cp(here('assets/logo.png'), here('dist/renderer/logo.png')),
]);
