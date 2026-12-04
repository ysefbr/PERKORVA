import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { headersForPath } from '../../scripts/security-headers.mjs';

// Browser tests (e2e/): the BUILT card behind `vite preview`, same-origin API proxy, production headers (§4.7).
const previewApi = process.env.LP_PREVIEW_API;

/**
 * Customer card (plan §23). The code is written against the React API; @preact/preset-vite maps
 * react / react-dom to preact/compat so the card fits its initial JS budget of ≤ 90 KB gzip
 * (§23.4, ADR 0010). The dashboard and admin apps keep React.
 */
export default defineConfig({
  plugins: [preact({ prerender: { enabled: false } }), tailwindcss()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  build: {
    rollupOptions: {
      input: { main: 'index.html', sw: 'src/sw.ts' },
      // The service worker must keep a stable URL (/sw.js) at the site root.
      output: { entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
  // Development: the card calls the API through this proxy (port 5175 → 3000). In production the
  // card origin calls the API origin directly; the API allows exactly CARD_APP_URL, without cookies.
  server: { proxy: { '/api': { target: process.env.VITE_DEV_API ?? 'http://localhost:3000', changeOrigin: false } } },
  ...(previewApi
    ? { preview: { proxy: { '/api': { target: previewApi, changeOrigin: false } }, headers: headersForPath('card', { api: previewApi }, '/') } }
    : {}),
});
