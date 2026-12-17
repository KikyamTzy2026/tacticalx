import { defineConfig } from 'vite';

// The client imports /shared (weapons, map, movement) from the repo root, so keep the whole repo visible.
export default defineConfig({
  server: { port: 5173, fs: { allow: ['..'] } },
  build: { chunkSizeWarningLimit: 1600 },
});
