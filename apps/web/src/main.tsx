import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.js';
import { initI18n } from './i18n.js';
import { initTheme, startErrorReporting } from '@lp/ui';
import './styles.css';

initTheme();

// §27.4: Sentry only when configured; the SDK loads as a separate chunk.
startErrorReporting(() => import('@sentry/browser'), {
  dsn: import.meta.env.VITE_SENTRY_DSN as string | undefined,
  environment: import.meta.env.VITE_APP_ENV as string | undefined,
  release: import.meta.env.VITE_RELEASE as string | undefined,
  app: 'web',
});

await initI18n();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
