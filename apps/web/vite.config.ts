import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path('./src'),
      // The shared packages are read from their source, so the website always matches the current contract.
      '@ownstream/shared': path('../../packages/shared/src/index.ts'),
      '@ownstream/look/stage': path('../../packages/look/src/scene/stage.ts'),
      '@ownstream/look/look.css': path('../../packages/look/src/look.css'),
      '@ownstream/look': path('../../packages/look/src/index.ts'),
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    css: false,
  },
});
