import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { headersForPath } from '../../scripts/security-headers.mjs';

// Browser tests (e2e/): the BUILT app behind `vite preview`, same-origin API proxy, production headers (§4.7).
const previewApi = process.env.LP_PREVIEW_API;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  // Development: same-origin API through the proxy, so the __Host- cookie and the Origin check
  // behave as in production (APP_ORIGIN=http://localhost:5173 in .env).
  server: { proxy: { '/api': { target: process.env.VITE_DEV_API ?? 'http://localhost:3000', changeOrigin: false } } },
  ...(previewApi
    ? { preview: { proxy: { '/api': { target: previewApi, changeOrigin: false } }, headers: headersForPath('web', { api: previewApi }, '/') } }
    : {}),
});
