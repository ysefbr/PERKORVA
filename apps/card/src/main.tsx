import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { initI18n } from './i18n.js';
import { device } from './lib/device.js';
import { initTheme, startErrorReporting } from '@lp/ui';
import './styles.css';

initTheme();

// §27.4: Sentry only when configured; the SDK loads as a separate chunk.
startErrorReporting(() => import('@sentry/browser'), {
  dsn: import.meta.env.VITE_SENTRY_DSN as string | undefined,
  environment: import.meta.env.VITE_APP_ENV as string | undefined,
  release: import.meta.env.VITE_RELEASE as string | undefined,
  app: 'card',
});

await initI18n();
// §23.3: cards older than 30 days leave the device list and the cache on start-up.
void device.sweep();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline app shell (§23.3). Production only: the dev server serves modules, not a built shell.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js', { scope: '/' }));
}
