import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths so the built game can be hosted from any folder (e.g. GitHub Pages).
  base: './',
  server: { host: true, port: 5173 },
  build: { chunkSizeWarningLimit: 2000 },
});
