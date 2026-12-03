import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  // Development: the card calls the API through this proxy (port 5175 → 3000). In production the
  // card origin calls the API origin directly; the API allows exactly CARD_APP_URL, without cookies.
  server: { proxy: { '/api': { target: process.env.VITE_DEV_API ?? 'http://localhost:3000', changeOrigin: false } } },
});
