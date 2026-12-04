import type { Alerts } from './alerts.js';

/**
 * In-process HTTP signals for the §27.4 alerts "5xx > 1 % for 5 minutes" and "p95 > 1 s", per
 * replica. One-minute buckets; the last five complete-or-current minutes are evaluated every minute.
 * Durations are sampled (at most 2,000 per minute) so memory stays bounded under load.
 */
const BUCKET_MS = 60_000;
const WINDOW_BUCKETS = 5;
const SAMPLES_PER_BUCKET = 2_000;

interface Bucket {
  start: number;
  total: number;
  errors: number;
  durations: number[];
}

export interface HttpWindow {
  total: number;
  errors: number;
  errorRate: number | null;
  p95Ms: number | null;
}

export const HTTP_THRESHOLDS = { minRequests: 20, errorRate: 0.01, p95Ms: 1_000 } as const;

export class HttpMetrics {
  private buckets: Bucket[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  record(status: number, durationMs: number): void {
    const start = Math.floor(this.now() / BUCKET_MS) * BUCKET_MS;
    let b = this.buckets[this.buckets.length - 1];
    if (!b || b.start !== start) {
      b = { start, total: 0, errors: 0, durations: [] };
      this.buckets.push(b);
      const oldest = start - (WINDOW_BUCKETS - 1) * BUCKET_MS;
      this.buckets = this.buckets.filter((x) => x.start >= oldest);
    }
    b.total += 1;
    if (status >= 500) b.errors += 1;
    if (b.durations.length < SAMPLES_PER_BUCKET) b.durations.push(durationMs);
    else {
      // Reservoir sampling keeps an unbiased sample of the minute.
      const i = Math.floor(Math.random() * b.total);
      if (i < SAMPLES_PER_BUCKET) b.durations[i] = durationMs;
    }
  }

  window(): HttpWindow {
    const oldest = Math.floor(this.now() / BUCKET_MS) * BUCKET_MS - (WINDOW_BUCKETS - 1) * BUCKET_MS;
    const live = this.buckets.filter((b) => b.start >= oldest);
    const total = live.reduce((n, b) => n + b.total, 0);
    const errors = live.reduce((n, b) => n + b.errors, 0);
    const d = live.flatMap((b) => b.durations).sort((a, b) => a - b);
    return {
      total,
      errors,
      errorRate: total ? errors / total : null,
      p95Ms: d.length ? d[Math.ceil(d.length * 0.95) - 1]! : null,
    };
  }

  /** Raises `http_5xx_rate` / `http_p95` when the 5-minute window crosses the thresholds. */
  evaluate(alerts: Alerts, surface: string): HttpWindow {
    const w = this.window();
    if (w.total >= HTTP_THRESHOLDS.minRequests) {
      if (w.errorRate! > HTTP_THRESHOLDS.errorRate) alerts.raise('http_5xx_rate', { surface, ...w }, { throttleMs: 15 * 60_000 });
      if (w.p95Ms! > HTTP_THRESHOLDS.p95Ms) alerts.raise('http_p95', { surface, ...w }, { throttleMs: 15 * 60_000 });
    }
    return w;
  }
}
