import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

/**
 * The public website (plan §P15.2): Vite builds ONLY the stylesheet and the islands script; the pages are
 * pre-rendered to static HTML afterwards by scripts/prerender.tsx, which reads the manifest for the
 * hashed file names.
 */
export default defineConfig({
  plugins: [tailwindcss()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  build: {
    manifest: true,
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: { input: { islands: 'src/client/islands.ts', styles: 'src/styles.css' } },
  },
});
