import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

export default defineConfig({
  root: __dirname,
  server: {
    port: 4173,
    strictPort: true,
    fs: {
      allow: [repoRoot],
    },
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['@z-canvas/sdk'],
  },
});
