import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  // Development: admin-api (SURFACE=platform, port 3001) behind a same-origin proxy, so the
  // __Host-lp_admin cookie and the exact-Origin check behave as in production (ADMIN_ORIGIN=http://localhost:5174).
  server: { proxy: { '/api': { target: process.env.VITE_DEV_ADMIN_API ?? 'http://localhost:3001', changeOrigin: false } } },
});
