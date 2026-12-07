import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { ProblemError, parseWith } from '../../core/http/problem.js';
import { clientIp } from '../../core/auth/middleware.js';
import { enforceRateLimit, RULES } from '../../core/rate-limit/rate-limit.js';
import type { ObjectStore } from '../../core/storage/object-store.js';
import { effectiveEntitlements, hasFeature, isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { walletTenantChanged } from '../../core/events/wallet-signals.js';

export const MAX_LOGO_BYTES = 512 * 1024;
export type LogoMime = 'image/png' | 'image/jpeg' | 'image/webp';

export const UploadLogoBody = z.strictObject({
  dataBase64: z.string().min(16).max(800_000),
});

export const logoKeyFor = (tenantId: string) => `logos/${tenantId}/logo`;

/** Sniffs PNG, JPEG, or WebP from magic bytes — never trusts client-supplied Content-Type. */
export function sniffImageMime(buf: Buffer): LogoMime | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export function logoUrlFor(branding: Record<string, unknown>, tenantId: string, apiBase = ''): string | null {
  if (typeof branding.logoKey !== 'string' || !branding.logoKey) return null;
  const v = typeof branding.logoVersion === 'number' ? branding.logoVersion : 1;
  return `${apiBase.replace(/\/$/, '')}/api/v1/public/logo/${tenantId}?v=${v}`;
}

export async function uploadTenantLogo(
  db: Kysely<Database>,
  store: ObjectStore,
  t: TenantContext,
  userId: string,
  dataBase64: string,
  meta: { ip: string | null; userAgent: string | null },
): Promise<Outcome<{ logoUrl: string }>> {
  const buf = Buffer.from(dataBase64, 'base64');
  if (buf.length === 0 || buf.length > MAX_LOGO_BYTES) {
    throw new ProblemError('VALIDATION_FAILED', undefined, {}, [{ path: 'dataBase64', code: 'too_big', message: 'logo must be at most 512 KB' }]);
  }
  const mime = sniffImageMime(buf);
  if (!mime) {
    throw new ProblemError('VALIDATION_FAILED', undefined, {}, [{ path: 'dataBase64', code: 'invalid_type', message: 'only PNG, JPEG and WebP images are allowed' }]);
  }

  return withTenantTx(db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'configure', 'update');
    if (isOutcome(locked)) return locked;
    const entitlements = await effectiveEntitlements(tx, t.tenantId, now);
    if (!hasFeature(entitlements, 'custom_branding')) return rejected(402, 'FEATURE_NOT_IN_PLAN', { feature: 'custom_branding' });

    const current = await tx.selectFrom('tenants').select(['branding']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    const key = logoKeyFor(t.tenantId);
    await store.put(key, buf, mime);

    const prevVer = typeof current.branding.logoVersion === 'number' ? current.branding.logoVersion : 0;
    const nextBranding = { ...current.branding, logoKey: key, logoMime: mime, logoVersion: prevVer + 1 };
    await tx.updateTable('tenants').set({ branding: nextBranding }).where('id', '=', t.tenantId).execute();

    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'tenant.logo_updated',
      targetType: 'tenant',
      targetId: t.tenantId,
      metadata: { mime, bytes: buf.length },
      ...meta,
    });
    await walletTenantChanged(tx, t.tenantId);
    return ok({ logoUrl: logoUrlFor(nextBranding, t.tenantId)! });
  });
}

export async function removeTenantLogo(
  db: Kysely<Database>,
  store: ObjectStore,
  t: TenantContext,
  userId: string,
  meta: { ip: string | null; userAgent: string | null },
): Promise<Outcome<{ removed: true }>> {
  return withTenantTx(db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx) => {
    const locked = await lockTenant(tx, t.tenantId, 'configure', 'update');
    if (isOutcome(locked)) return locked;

    const current = await tx.selectFrom('tenants').select(['branding']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    const rest = Object.fromEntries(Object.entries(current.branding).filter(([k]) => k !== 'logoKey' && k !== 'logoMime' && k !== 'logoVersion'));
    await tx.updateTable('tenants').set({ branding: rest }).where('id', '=', t.tenantId).execute();
    await store.delete(logoKeyFor(t.tenantId));

    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'tenant.logo_removed',
      targetType: 'tenant',
      targetId: t.tenantId,
      ...meta,
    });
    await walletTenantChanged(tx, t.tenantId);
    return ok({ removed: true as const });
  });
}

const TenantIdParam = z.object({ tenantId: z.uuid().transform((s) => s.toLowerCase()) });

/** GET /api/v1/public/logo/:tenantId — serves uploaded business logos from ObjectStore. */
export function publicLogoRouter(store: ObjectStore, db?: Kysely<Database>): Router {
  const r = Router();
  r.get('/:tenantId', async (req, res) => {
    const { tenantId } = parseWith(TenantIdParam, req.params);
    if (db) {
      await enforceRateLimit(db, RULES.publicLogoPerIp, clientIp(req) ?? 'unknown');
      // tenants is under forced RLS: without the tenant context the row is invisible and every logo 404s.
      const tenant = await withTenantTx(db, { tenantId, userId: null, actorType: 'customer' }, (tx) =>
        tx.selectFrom('tenants').select(['status', 'purged_at', 'branding']).where('id', '=', tenantId).executeTakeFirst(),
      );
      if (!tenant || tenant.purged_at !== null || tenant.status === 'archived' || tenant.status === 'cancelled' || !tenant.branding.logoKey) {
        res.setHeader('Cache-Control', 'public, max-age=60');
        res.status(404).end();
        return;
      }
    }
    const buf = await store.get(logoKeyFor(tenantId));
    const mime = buf ? sniffImageMime(buf) : null;
    if (!buf || !mime) {
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  });
  return r;
}
