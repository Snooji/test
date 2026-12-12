import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Two pages: the game, and the layout editor that frames the game (see src/layout-editor.js).
export default defineConfig({
  build: {
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), 'layout-editor': resolve(import.meta.dirname, 'layout-editor.html') },
    },
  },
});
