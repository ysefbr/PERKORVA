import type { Logger } from 'pino';

/**
 * Alerts (plan §27.4). An alert is one structured log line at level `error` with an `alert` field
 * (the log drain notifies on it) and, when Sentry is configured, a Sentry event. Each alert key is
 * raised at most once per throttle window per process, so a lasting condition does not flood.
 */
export const ALERT_CODES = [
  'http_5xx_rate',
  'http_p95',
  'queue_lag',
  'dead_letters',
  'deadlocks',
  'certificate_expiring',
  'payment_unmatched',
  'loyalty_reconciliation',
  'restore_check_failed',
] as const;
export type AlertCode = (typeof ALERT_CODES)[number];

export interface Alerts {
  raise(code: AlertCode, details: Record<string, unknown>, options?: { key?: string; throttleMs?: number }): boolean;
}

export interface AlertReporter {
  (code: AlertCode, details: Record<string, unknown>): void;
}

export function createAlerts(logger: Logger, options: { now?: () => number; report?: AlertReporter | null } = {}): Alerts {
  const now = options.now ?? Date.now;
  const last = new Map<string, number>();
  return {
    raise(code, details, { key = '', throttleMs = 60 * 60_000 } = {}) {
      const id = `${code}:${key}`;
      const t = now();
      const previous = last.get(id);
      if (previous !== undefined && t - previous < throttleMs) return false;
      last.set(id, t);
      logger.error({ alert: code, ...details }, `ALERT ${code}`);
      options.report?.(code, details);
      return true;
    },
  };
}
