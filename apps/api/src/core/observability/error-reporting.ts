import type { Logger } from 'pino';
import type { AlertCode, AlertReporter } from './alerts.js';

/**
 * Error tracking (plan §27.4): Sentry for every service, release-tagged with the commit SHA. Optional:
 * without `SENTRY_DSN` nothing is loaded and errors only go to the logs. Events carry no personal data:
 * no request body, cookies, headers, query strings or user; the URL is reduced to its path.
 */
export interface ErrorReporter {
  exception(err: unknown, context?: Record<string, unknown>): void;
  alert: AlertReporter;
}

let current: ErrorReporter | null = null;

export const reportError = (err: unknown, context?: Record<string, unknown>): void => current?.exception(err, context);
export const errorReporter = (): ErrorReporter | null => current;

interface MinimalEvent {
  request?: { url?: string | undefined; method?: string | undefined } | undefined;
  user?: unknown;
  breadcrumbs?: unknown;
}

/** Strips everything but method and path from the request; drops user and breadcrumbs. */
export function scrubEvent<E extends MinimalEvent>(event: E): E {
  if (event.request) {
    const url = typeof event.request.url === 'string' ? event.request.url.split(/[?#]/)[0] : undefined;
    event.request = { ...(url ? { url } : {}), ...(event.request.method ? { method: event.request.method } : {}) };
  }
  delete event.user;
  delete event.breadcrumbs;
  return event;
}

export async function initErrorReporting(
  env: { SENTRY_DSN?: string | undefined; SENTRY_RELEASE?: string | undefined; APP_ENV: string },
  service: string,
  logger: Logger,
): Promise<ErrorReporter | null> {
  if (!env.SENTRY_DSN) return null;
  const Sentry = await import('@sentry/node');
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.APP_ENV,
    ...(env.SENTRY_RELEASE ? { release: env.SENTRY_RELEASE } : {}),
    tracesSampleRate: 0,
    defaultIntegrations: false,
    integrations: [Sentry.onUncaughtExceptionIntegration(), Sentry.onUnhandledRejectionIntegration(), Sentry.linkedErrorsIntegration()],
    initialScope: { tags: { service } },
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: () => null,
  });
  current = {
    exception: (err, context) => {
      Sentry.captureException(err, context ? { extra: context } : undefined);
    },
    alert: (code: AlertCode, details) => {
      Sentry.captureMessage(`ALERT ${code}`, { level: 'error', tags: { alert: code }, extra: details });
    },
  };
  logger.info({ service }, 'error reporting enabled');
  return current;
}
