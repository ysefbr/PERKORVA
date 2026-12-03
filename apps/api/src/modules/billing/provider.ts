import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ObjectStore } from '../../core/storage/object-store.js';

/**
 * Provider-neutral payment gateway interface (plan §15.5). Only the gateway chosen in DEC-12 will get a
 * real adapter, after the EXT-04 sandbox spike; until then manual payments are the only production
 * method and `FakeProvider` exists for development and tests (ADR 0012).
 */
export interface RawWebhook {
  method: string;
  headers: Record<string, string>;
  /** Exact request body as received (signatures are computed over these bytes). */
  body: string;
  query: Record<string, string>;
}

export interface ProviderStatus {
  status: 'pending' | 'succeeded' | 'failed';
  amountMinor: number;
  currency: string;
  paidAt?: Date;
}

export interface PaymentProvider {
  readonly id: string;
  /** Header names kept in payment_events.headers (allow-list; everything else is dropped). */
  readonly webhookHeaders: readonly string[];
  createPayment(i: { invoiceId: string; amountMinor: number; currency: string; returnUrl: string; webhookUrl: string }): Promise<{ providerRef: string; redirectUrl: string }>;
  parseNotification(raw: RawWebhook): { dedupeKey: string; providerRef: string | null } | null;
  verifySignature?(raw: RawWebhook): boolean;
  fetchStatus(providerRef: string): Promise<ProviderStatus>;
  refund?(providerRef: string, amountMinor: number): Promise<{ refundRef: string }>;
}

export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');

interface FakeState {
  invoiceId: string;
  amountMinor: number;
  currency: string;
  status: ProviderStatus['status'];
  paidAt: string | null;
  returnUrl: string;
  webhookUrl: string;
  refunds: { ref: string; amountMinor: number }[];
}

/**
 * Development and test gateway. State lives in the object store so the API (which creates payments)
 * and the worker (which fetches statuses) see the same data. Webhooks carry `{eventId, ref}` signed
 * with HMAC-SHA256 in `x-fake-signature`. Never enabled in production (env validation).
 */
export class FakeProvider implements PaymentProvider {
  readonly id = 'fake';
  readonly webhookHeaders = ['content-type', 'user-agent', 'x-fake-signature'];

  constructor(
    private readonly store: ObjectStore,
    private readonly secret: string,
    /** Base URL of the API that serves the dev checkout page (`/dev/fake-gateway/{ref}`). */
    private readonly checkoutBase: string,
  ) {}

  private key = (ref: string) => {
    if (!/^fk_[a-f0-9]{24}$/.test(ref)) throw new Error('invalid fake reference');
    return `fake-gateway/${ref}.json`;
  };

  async state(ref: string): Promise<FakeState | null> {
    const raw = await this.store.get(this.key(ref));
    return raw ? (JSON.parse(raw.toString('utf8')) as FakeState) : null;
  }

  private async save(ref: string, s: FakeState): Promise<void> {
    await this.store.put(this.key(ref), Buffer.from(JSON.stringify(s)), 'application/json');
  }

  async createPayment(i: { invoiceId: string; amountMinor: number; currency: string; returnUrl: string; webhookUrl: string }) {
    const providerRef = `fk_${randomBytes(12).toString('hex')}`;
    await this.save(providerRef, { ...i, status: 'pending', paidAt: null, refunds: [] });
    return { providerRef, redirectUrl: `${this.checkoutBase.replace(/\/$/, '')}/dev/fake-gateway/${providerRef}` };
  }

  sign(body: string): string {
    return createHmac('sha256', this.secret).update(body).digest('hex');
  }

  parseNotification(raw: RawWebhook) {
    try {
      const j = JSON.parse(raw.body) as { eventId?: unknown; ref?: unknown };
      const ref = typeof j.ref === 'string' ? j.ref : null;
      const dedupeKey = typeof j.eventId === 'string' && j.eventId.length <= 100 ? j.eventId : sha256Hex(raw.body);
      return { dedupeKey, providerRef: ref };
    } catch {
      return null;
    }
  }

  verifySignature(raw: RawWebhook): boolean {
    const presented = raw.headers['x-fake-signature'] ?? '';
    const expected = this.sign(raw.body);
    return presented.length === expected.length && timingSafeEqual(Buffer.from(presented), Buffer.from(expected));
  }

  async fetchStatus(ref: string): Promise<ProviderStatus> {
    const s = await this.state(ref);
    if (!s) throw new Error('unknown fake payment');
    return { status: s.status, amountMinor: s.amountMinor, currency: s.currency, ...(s.paidAt ? { paidAt: new Date(s.paidAt) } : {}) };
  }

  async refund(ref: string, amountMinor: number) {
    const s = await this.state(ref);
    if (!s || s.status !== 'succeeded') throw new Error('fake payment not refundable');
    const refundRef = `fkr_${randomBytes(8).toString('hex')}`;
    s.refunds.push({ ref: refundRef, amountMinor });
    await this.save(ref, s);
    return { refundRef };
  }

  /** Dev/test: the "customer" completes or fails the payment at the gateway; returns the webhook to send. */
  async complete(ref: string, status: 'succeeded' | 'failed', opts: { amountMinor?: number; paidAt?: Date } = {}): Promise<{ raw: RawWebhook; returnUrl: string }> {
    const s = await this.state(ref);
    if (!s) throw new Error('unknown fake payment');
    s.status = status;
    if (opts.amountMinor !== undefined) s.amountMinor = opts.amountMinor;
    s.paidAt = status === 'succeeded' ? (opts.paidAt ?? new Date()).toISOString() : null;
    await this.save(ref, s);
    return { raw: this.webhook(ref), returnUrl: s.returnUrl };
  }

  /** A signed notification for `ref` (tests also forge unsigned ones). */
  webhook(ref: string, eventId = `evt_${randomBytes(8).toString('hex')}`): RawWebhook {
    const body = JSON.stringify({ eventId, ref });
    return { method: 'POST', headers: { 'content-type': 'application/json', 'x-fake-signature': this.sign(body) }, body, query: {} };
  }
}

/** Development stand-in secret for the fake gateway (not a credential: the fake is refused in production). */
export const FAKE_GATEWAY_DEV_SECRET = 'fake-gateway-dev-secret-not-for-production';

export function providerFromEnv(
  env: { APP_ENV: string; PAYMENT_PROVIDER: 'none' | 'fake'; FAKE_GATEWAY_SECRET?: string | undefined },
  store: ObjectStore,
  apiUrl: string,
): PaymentProvider | null {
  if (env.PAYMENT_PROVIDER !== 'fake') return null;
  if (env.APP_ENV === 'production') throw new Error('the fake gateway is not allowed in production');
  return new FakeProvider(store, env.FAKE_GATEWAY_SECRET ?? FAKE_GATEWAY_DEV_SECRET, apiUrl);
}
