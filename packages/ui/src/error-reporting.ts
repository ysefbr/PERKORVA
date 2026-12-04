/**
 * Browser error tracking (plan §27.4, §12.5 "Sentry scrubbing"). Started only when `VITE_SENTRY_DSN` is
 * set; the SDK is a lazily loaded chunk, so the initial bundles do not grow. Events carry no personal
 * data: no user, no breadcrumbs (they hold URLs and clicks), no headers but the user agent, and URLs
 * lose their query and fragment (auth links carry tokens in the fragment) and the card token in /c/….
 */
interface SentryLike {
  init(options: Record<string, unknown>): void;
}

interface BrowserEvent {
  request?: { url?: string | undefined; headers?: Record<string, string> | undefined } | undefined;
  user?: unknown;
  breadcrumbs?: unknown;
}

/** Path only; card tokens replaced. */
export function scrubUrl(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  return path.replace(/\/c\/[^/]+/, '/c/[token]').replace(/\/j\/[^/]+/, '/j/[business]');
}

export function scrubBrowserEvent<E extends BrowserEvent>(event: E): E {
  if (event.request) {
    const ua = event.request.headers?.['User-Agent'];
    event.request = { ...(event.request.url ? { url: scrubUrl(event.request.url) } : {}), ...(ua ? { headers: { 'User-Agent': ua } } : {}) };
  }
  delete event.user;
  delete event.breadcrumbs;
  return event;
}

export function startErrorReporting(
  load: () => Promise<SentryLike>,
  opts: { dsn?: string | undefined; environment?: string | undefined; release?: string | undefined; app: 'web' | 'card' | 'admin' },
): void {
  if (!opts.dsn) return;
  void load()
    .then((sentry) =>
      sentry.init({
        dsn: opts.dsn,
        environment: opts.environment ?? 'production',
        ...(opts.release ? { release: opts.release } : {}),
        tracesSampleRate: 0,
        sendDefaultPii: false,
        initialScope: { tags: { app: opts.app } },
        beforeBreadcrumb: () => null,
        beforeSend: (event: BrowserEvent) => scrubBrowserEvent(event),
      }),
    )
    .catch(() => undefined); // error tracking must never break the app
}
