import type { PassContent } from '../pass-content.js';
import type { Availability, CreatedPass, SyncResult, TenantCtx, WalletPassRow, WalletProvider, WalletProviderId } from './wallet-provider.js';

/**
 * Wallet provider stand-in (plan §18.2 build order: the foundation is tested with a fake provider).
 * Records every call with the content it received; results can be scripted per call. Used in tests
 * and with `WALLET_PROVIDERS=fake` in development (refused in production).
 */
export interface FakeCall {
  op: 'ensure' | 'create' | 'sync' | 'invalidate';
  tenantId: string;
  serial?: string;
  content: PassContent;
  devices?: string[];
}

export class FakeWalletProvider implements WalletProvider {
  readonly calls: FakeCall[] = [];
  private scripted: SyncResult[] = [];
  availability: Availability = { ok: true };
  expiresAt: Date | null = null;

  constructor(readonly id: WalletProviderId) {}

  /** The next sync/invalidate/ensure calls return these results, in order (then success). */
  script(...results: SyncResult[]): void {
    this.scripted.push(...results);
  }

  private next(): SyncResult {
    return this.scripted.shift() ?? { outcome: 'success', httpStatus: 200 };
  }

  async isAvailable(): Promise<Availability> {
    return this.availability;
  }

  certificateExpiresAt(): Date | null {
    return this.expiresAt;
  }

  async ensureTenantResources(ctx: TenantCtx, c: PassContent): Promise<SyncResult & { externalId?: string }> {
    this.calls.push({ op: 'ensure', tenantId: ctx.tenantId, content: c });
    return { ...this.next(), externalId: `fake.tenant_${ctx.tenantId.replace(/-/g, '')}` };
  }

  async createPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<CreatedPass> {
    this.calls.push({ op: 'create', tenantId: ctx.tenantId, serial: pass.serial_number, content: c });
    if (this.id === 'apple') return { kind: 'pkpass', bytes: Buffer.from(JSON.stringify({ fake: true, serial: pass.serial_number, content: c })) };
    return { kind: 'save_url', url: `https://pay.google.com/gp/v/save/fake.${pass.serial_number}` };
  }

  async syncPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult> {
    this.calls.push({ op: 'sync', tenantId: ctx.tenantId, serial: pass.serial_number, content: c, ...(ctx.devices ? { devices: ctx.devices.map((d) => d.id) } : {}) });
    return this.next();
  }

  async invalidate(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult> {
    this.calls.push({ op: 'invalidate', tenantId: ctx.tenantId, serial: pass.serial_number, content: c });
    return this.next();
  }
}
