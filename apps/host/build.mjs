// Bundles the host app into dist/. Everything except Electron and koffi ends up inside the bundles,
// so the packaged app does not need a node_modules folder for them.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const common = {
  bundle: true,
  absWorkingDir: here('.'),
  alias: { '@ownstream/shared': here('../../packages/shared/src/index.ts') },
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

await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js' }),
  build({ ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js' }),
  build({ ...node, entryPoints: ['src/headless.ts'], outfile: 'dist/headless.js' }),
  build({ ...node, entryPoints: ['src/headless-stream.ts'], outfile: 'dist/headless-stream.js' }),
  build({ ...common, platform: 'browser', format: 'iife', entryPoints: ['src/renderer/renderer.ts'], outfile: 'dist/renderer/renderer.js' }),
  build({ ...node, entryPoints: ['src/stream/stream-preload.ts'], outfile: 'dist/stream/stream-preload.js' }),
  build({ ...common, platform: 'browser', format: 'iife', entryPoints: ['src/stream/stream-window.ts'], outfile: 'dist/stream/stream-window.js' }),
  cp(here('src/stream/stream.html'), here('dist/stream/stream.html')),
  cp(here('src/renderer/index.html'), here('dist/renderer/index.html')),
  cp(here('src/renderer/styles.css'), here('dist/renderer/styles.css')),
]);
