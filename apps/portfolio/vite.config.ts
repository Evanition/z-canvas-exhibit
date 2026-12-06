import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const sdkEntry = path.resolve(repoRoot, 'packages/sdk/src/index.ts');

export default defineConfig({
  root: __dirname,
  base: './',
  resolve: {
    alias: {
      '@z-canvas/sdk': sdkEntry,
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [repoRoot],
    },
  },
  preview: {
    port: 4174,
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['@z-canvas/sdk'],
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
    emptyOutDir: true,
  },
});
