import { defineConfig } from 'vite';

// Second page so the #12 prototype reaches Vercel previews; drop it with the prototype.
export default defineConfig({
  build: { rollupOptions: { input: { main: 'index.html', planEditor: 'prototype/plan-editor.html' } } },
});
