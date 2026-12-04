import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { currentTotp, newTotpSecret, totpStep } from '../../src/core/auth/totp.js';
import { createAlerts, type AlertCode } from '../../src/core/observability/alerts.js';
import { scrubEvent } from '../../src/core/observability/error-reporting.js';
import { HttpMetrics } from '../../src/core/observability/http-metrics.js';
import { evaluateOpsSignals, type OpsSignals } from '../../src/core/observability/ops-monitor.js';

function recorder(now: () => number) {
  const lines: Record<string, unknown>[] = [];
  const reported: AlertCode[] = [];
  const logger = pino({ level: 'info' }, { write: (s: string) => void lines.push(JSON.parse(s)) });
  return { alerts: createAlerts(logger, { now, report: (code) => void reported.push(code) }), lines, reported };
}

describe('alerts (§27.4)', () => {
  it('logs one error line with the alert code, reports it, and throttles per key', () => {
    let t = 0;
    const r = recorder(() => t);
    expect(r.alerts.raise('queue_lag', { queue: 'a' }, { key: 'a', throttleMs: 1000 })).toBe(true);
    expect(r.alerts.raise('queue_lag', { queue: 'a' }, { key: 'a', throttleMs: 1000 })).toBe(false);
    expect(r.alerts.raise('queue_lag', { queue: 'b' }, { key: 'b', throttleMs: 1000 })).toBe(true);
    t = 1000;
    expect(r.alerts.raise('queue_lag', { queue: 'a' }, { key: 'a', throttleMs: 1000 })).toBe(true);
    expect(r.lines).toHaveLength(3);
    expect(r.lines[0]).toMatchObject({ level: 50, alert: 'queue_lag', queue: 'a', msg: 'ALERT queue_lag' });
    expect(r.reported).toEqual(['queue_lag', 'queue_lag', 'queue_lag']);
  });
});

describe('HTTP signals: 5xx > 1 % and p95 > 1 s over 5 minutes', () => {
  it('stays quiet below the minimum volume and for healthy traffic', () => {
    let t = 0;
    const m = new HttpMetrics(() => t);
    const r = recorder(() => t);
    for (let i = 0; i < 10; i++) m.record(500, 2000);
    expect(m.evaluate(r.alerts, 'tenant')).toMatchObject({ total: 10, errors: 10 });
    expect(r.lines).toHaveLength(0);
    for (let i = 0; i < 1000; i++) m.record(200, 50);
    t = 60_000;
    m.evaluate(r.alerts, 'tenant');
    expect(r.lines).toHaveLength(0); // 10 / 1010 < 1 %; p95 = 50 ms
  });

  it('raises both alerts, then forgets buckets older than 5 minutes', () => {
    let t = 0;
    const m = new HttpMetrics(() => t);
    const r = recorder(() => t);
    for (let i = 0; i < 100; i++) m.record(i < 2 ? 503 : 200, i < 90 ? 100 : 1500);
    const w = m.evaluate(r.alerts, 'tenant');
    expect(w.errorRate).toBe(0.02);
    expect(w.p95Ms).toBe(1500);
    expect(r.lines.map((l) => l.alert)).toEqual(['http_5xx_rate', 'http_p95']);
    t = 5 * 60_000;
    m.record(200, 10);
    expect(m.window()).toMatchObject({ total: 1, errors: 0, p95Ms: 10 });
  });
});

const quiet: OpsSignals = { queueLag: [], lastHour: { finished: 500, deadLetters: 0 }, deadlocksTotal: 7, certificates: [], unmatchedPayments24h: 0 };

describe('ops monitor thresholds', () => {
  it('raises nothing for a healthy sample and only sets the deadlock baseline on the first run', () => {
    const r = recorder(() => 0);
    expect(evaluateOpsSignals(r.alerts, quiet, null)).toEqual([]);
    expect(evaluateOpsSignals(r.alerts, quiet, 7)).toEqual([]);
  });

  it('queue lag > 5 min, dead letters > 1 %/h, any new deadlock, certificate < 30 days, unmatched payments', () => {
    const r = recorder(() => 0);
    const s: OpsSignals = {
      queueLag: [
        { queue: 'notify.send', waiting: 3, lagSeconds: 301 },
        { queue: 'wallet.apple.sync', waiting: 1, lagSeconds: 299 },
      ],
      lastHour: { finished: 100, deadLetters: 2 },
      deadlocksTotal: 9,
      certificates: [
        { provider: 'apple', daysLeft: 29 },
        { provider: 'google', daysLeft: 30 },
      ],
      unmatchedPayments24h: 1,
    };
    expect(evaluateOpsSignals(r.alerts, s, 7)).toEqual(['queue_lag', 'dead_letters', 'deadlocks', 'certificate_expiring', 'payment_unmatched']);
    expect(r.lines.find((l) => l.alert === 'queue_lag')).toMatchObject({ queue: 'notify.send', lagSeconds: 301 });
    expect(r.lines.find((l) => l.alert === 'deadlocks')).toMatchObject({ newDeadlocks: 2 });
    // 1 dead letter in 100 is exactly 1 %: not above the threshold.
    const r2 = recorder(() => 0);
    expect(evaluateOpsSignals(r2.alerts, { ...quiet, lastHour: { finished: 100, deadLetters: 1 } }, null)).toEqual([]);
  });
});

describe('error reporting scrubs personal data', () => {
  it('keeps method and path only; drops user and breadcrumbs', () => {
    const e = scrubEvent({
      request: { url: 'https://card.example/c/SECRET?x=1#token=abc', method: 'GET' },
      user: { email: 'a@b.c' },
      breadcrumbs: [{ message: 'x' }],
    });
    expect(e).toEqual({ request: { url: 'https://card.example/c/SECRET', method: 'GET' } });
  });
});

describe('TOTP time steps (replay protection)', () => {
  it('returns the step of a code within ±1 step, null otherwise', () => {
    const secret = newTotpSecret();
    const t = 1_700_000_000_000;
    const step = Math.floor(t / 30_000);
    expect(totpStep(secret, currentTotp(secret, t), t)).toBe(step);
    expect(totpStep(secret, currentTotp(secret, t - 30_000), t)).toBe(step - 1);
    expect(totpStep(secret, currentTotp(secret, t + 30_000), t)).toBe(step + 1);
    expect(totpStep(secret, currentTotp(secret, t - 90_000), t)).toBeNull();
    expect(totpStep(secret, 'abcdef', t)).toBeNull();
  });
});
