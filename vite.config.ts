import { readdirSync, existsSync } from 'node:fs';
import { defineConfig } from 'vite';

// Every prototype/<name>/index.html becomes its own page at /prototype/<name>/ (see prototype/README.md).
const prototypes = Object.fromEntries(readdirSync('prototype', { withFileTypes: true })
  .filter(d => d.isDirectory() && existsSync(`prototype/${d.name}/index.html`))
  .map(d => [`prototype-${d.name}`, `prototype/${d.name}/index.html`]));

export default defineConfig({
  build: { rollupOptions: { input: { main: 'index.html', ...prototypes } } },
});
