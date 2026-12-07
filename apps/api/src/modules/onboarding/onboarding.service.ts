import { sql, type Kysely, type Transaction } from 'kysely';
import { money, ok, rejected, SLUG, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { emailHash, phoneHash } from '../../core/crypto/crypto.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { DEFAULT_TENANT_SETTINGS } from '@lp/contracts';
import { toTenantView, transitionTenant, type TenantView } from '../tenants/index.js';
import type { CreateTenantBody, StartTrialBody } from './onboarding.schemas.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export const MAX_PENDING_TENANTS = 3;

/** Host labels and paths that must never become a business slug (they appear in URLs we own). */
const RESERVED_SLUGS = new Set([
  'admin', 'api', 'app', 'apps', 'assets', 'auth', 'billing', 'blog', 'card', 'cards', 'docs', 'help', 'login', 'logout',
  'mail', 'onboarding', 'platform', 'register', 'root', 'settings', 'signup', 'static', 'status', 'support', 'www',
]);

/** Default location name, in the business's language (renamable, plan §14.1 step 3). */
const MAIN_BRANCH: Record<AppLocale, string> = { fr: 'Principal', ar: 'الفرع الرئيسي', en: 'Main' };

/** GET /onboarding/slug-availability — a hint for the form; creation re-checks under the unique index. */
export async function slugAvailable(db: Kysely<Database>, slug: string): Promise<{ slug: string; available: boolean }> {
  if (!SLUG.test(slug) || RESERVED_SLUGS.has(slug)) return { slug, available: false };
  const { rows } = await sql<{ available: boolean }>`select is_slug_available(${slug}) as available`.execute(db);
  return { slug, available: rows[0]?.available === true };
}

/**
 * POST /onboarding/tenants (plan §14.1 step 3). One transaction under the NEW tenant's context creates
 * the pending tenant, the owner membership, the default location, the draft loyalty program and
 * the audit row.
 */
export async function createTenant(
  db: Kysely<Database>,
  userId: string,
  body: CreateTenantBody,
  meta: RequestMeta,
): Promise<Outcome<{ tenant: TenantView }>> {
  const user = await db.selectFrom('users').select(['email_verified_at', 'status']).where('id', '=', userId).executeTakeFirst();
  if (!user || user.status !== 'active') return rejected(401, 'UNAUTHENTICATED');
  if (!user.email_verified_at) return rejected(403, 'EMAIL_NOT_VERIFIED');
  // Account separation (plan §4.5, DEC-22): platform staff never hold tenant memberships.
  const platformRole = await db.selectFrom('platform_role_assignments').select('id').where('user_id', '=', userId).where('revoked_at', 'is', null).executeTakeFirst();
  if (platformRole) return rejected(403, 'FORBIDDEN', { reason: 'account_separation' });

  const category = await db.selectFrom('business_categories').select('id').where('code', '=', body.categoryCode).where('status', '=', 'active').executeTakeFirst();
  if (!category) return rejected(404, 'CATEGORY_NOT_FOUND');
  if (RESERVED_SLUGS.has(body.slug)) return rejected(409, 'SLUG_TAKEN');

  const tenantId = uuidv7();
  try {
    return await withTenantTx(db, { tenantId, userId, actorType: 'user' }, async (tx) => {
      // Serializes this user's creations so the pending cap below cannot be raced.
      await sql`select pg_advisory_xact_lock(hashtextextended(${`onboarding:${userId}`}, 0))`.execute(tx);
      await tx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().executeTakeFirstOrThrow();
      const platformRoleTx = await tx.selectFrom('platform_role_assignments').select('id').where('user_id', '=', userId).where('revoked_at', 'is', null).executeTakeFirst();
      if (platformRoleTx) return rejected(403, 'FORBIDDEN', { reason: 'account_separation' });
      const { rows: owned } = await sql<{ tenant_status: string; role: string }>`
        select tenant_status, role from resolve_memberships_for_user(${userId}::uuid)`.execute(tx);
      const pending = owned.filter((m) => m.role === 'owner' && m.tenant_status === 'pending').length;
      if (pending >= MAX_PENDING_TENANTS) return rejected(403, 'FORBIDDEN', { reason: 'pending_tenant_limit', limit: MAX_PENDING_TENANTS });

      const { rows: free } = await sql<{ available: boolean }>`select is_slug_available(${body.slug}) as available`.execute(tx);
      if (!free[0]?.available) return rejected(409, 'SLUG_TAKEN');

      const tenant = await tx
        .insertInto('tenants')
        .values({
          id: tenantId,
          category_id: category.id,
          slug: body.slug,
          name: body.name,
          phone_e164: body.phone,
          address: { city: body.city },
          timezone: body.timezone,
          locale: body.locale,
          settings: DEFAULT_TENANT_SETTINGS,
          onboarding_step: 'business_details',
          created_by: userId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      const membershipId = uuidv7();
      await tx.insertInto('tenant_memberships').values({ id: membershipId, tenant_id: tenantId, user_id: userId, role: 'owner' }).execute();
      await tx.insertInto('branches').values({ id: uuidv7(), tenant_id: tenantId, name: MAIN_BRANCH[body.locale] }).execute();
      // §14.1 step 3: a draft loyalty program with no version yet (rules are chosen in the loyalty step).
      await tx.insertInto('loyalty_programs').values({ id: uuidv7(), tenant_id: tenantId }).execute();
      await recordAudit(tx, {
        tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: membershipId,
        action: 'tenant.created',
        targetType: 'tenant',
        targetId: tenantId,
        metadata: { categoryCode: body.categoryCode, slug: body.slug },
        ...meta,
      });
      return ok({ tenant: toTenantView(tenant) }, 201);
    });
  } catch (err) {
    if (uniqueViolation(err) === 'tenants_slug_key') return rejected(409, 'SLUG_TAKEN');
    throw err;
  }
}

/** GET /t/{slug}/onboarding: resumable checklist (plan §14.1) computed from data, not stored flags. */
export async function onboardingStatus(db: Kysely<Database>, t: TenantContext, userId: string) {
  return withTenantTx(db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx) => {
    const tenant = await tx.selectFrom('tenants').selectAll().where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    const sub = await tx.selectFrom('subscriptions').select('id').where('tenant_id', '=', t.tenantId).executeTakeFirst();
    const members = await tx
      .selectFrom('tenant_memberships')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('tenant_id', '=', t.tenantId)
      .where('status', '=', 'active')
      .executeTakeFirstOrThrow();
    const services = await tx
      .selectFrom('services')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('tenant_id', '=', t.tenantId)
      .where('status', '=', 'active')
      .executeTakeFirstOrThrow();
    const roster = await tx.selectFrom('staff_members').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', t.tenantId).executeTakeFirstOrThrow();
    const invited = await tx.selectFrom('invitations').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', t.tenantId).executeTakeFirstOrThrow();
    const address = (tenant.address ?? {}) as { line1?: string };
    const program = await tx.selectFrom('loyalty_programs').select('current_version_id').where('tenant_id', '=', t.tenantId).executeTakeFirst();
    // One trial per owner email and per business phone (startTrial): say so before the owner picks a plan.
    const ownerHash = emailHash(await ownerEmail(tx, userId));
    const used = await tx
      .selectFrom('trial_grants')
      .select('id')
      .where((eb) => {
        const byEmail = eb('email_hash', '=', ownerHash);
        return tenant.phone_e164 ? eb.or([byEmail, eb('phone_hash', '=', phoneHash(tenant.phone_e164))]) : byEmail;
      })
      .executeTakeFirst();
    const pending = tenant.status === 'pending';
    return ok({
      step: tenant.onboarding_step,
      status: tenant.status,
      trialAvailable: used === undefined,
      // A checkout was started from pending (first purchase without trial): the business waits for the payment.
      paymentPending: pending && sub !== undefined,
      checklist: [
        { key: 'category', done: true, optional: false },
        { key: 'business', done: true, optional: false },
        { key: 'business_details', done: Boolean(address.line1), optional: true },
        { key: 'services', done: services.n > 0, optional: false },
        // Done once the business left pending (trial started or first payment verified), not when a checkout merely began.
        { key: 'plan', done: !pending, optional: false },
        { key: 'loyalty', done: program?.current_version_id != null, optional: false },
        { key: 'team', done: members.n > 1 || roster.n > 0 || invited.n > 0, optional: true },
        { key: 'activate', done: tenant.onboarding_step === 'done', optional: false },
      ],
    });
  });
}

/**
 * DELETE /t/{slug}/onboarding: the owner gives up on a business that never started (still pending, no
 * checkout begun). It is archived, which hides it and frees one of the MAX_PENDING_TENANTS slots.
 */
export async function abandonBusiness(db: Kysely<Database>, t: TenantContext, userId: string, meta: RequestMeta) {
  return withTenantTx(db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'onboarding', 'update');
    if (isOutcome(locked)) return locked;
    const sub = await tx.selectFrom('subscriptions').select('id').where('tenant_id', '=', t.tenantId).executeTakeFirst();
    if (sub) return rejected(409, 'INVALID_TRANSITION', { reason: 'payment_started' });
    const moved = await transitionTenant(tx, {
      tenantId: t.tenantId,
      to: 'archived',
      reason: 'abandoned during setup',
      now,
      actor: { type: 'user', userId, membershipId: t.membershipId },
    });
    if (moved.kind === 'rejected') return moved;
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'tenant.abandoned',
      targetType: 'tenant',
      targetId: t.tenantId,
      ...meta,
    });
    return ok({ archived: true as const });
  });
}

async function ownerEmail(tx: Transaction<Database>, userId: string): Promise<string> {
  return (await tx.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow()).email;
}

/**
 * POST /t/{slug}/onboarding/start-trial (plan §14.1 step 6). One trial per owner email and per business
 * phone (trial_grants unique hashes); creates the trialing subscription and moves pending → trial.
 */
export async function startTrial(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  body: StartTrialBody,
  meta: RequestMeta,
) {
  return withTenantTx(db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'onboarding', 'update');
    if (isOutcome(locked)) return locked;

    const plan = await tx.selectFrom('plans').selectAll().where('code', '=', body.planCode).where('status', '=', 'active').where('is_public', '=', true).executeTakeFirst();
    if (!plan) return rejected(404, 'PLAN_NOT_FOUND');
    const price = body.billingInterval === 'month' ? plan.price_monthly_minor : plan.price_annual_minor;
    if (price === null) return rejected(404, 'PLAN_NOT_FOUND', { billingInterval: body.billingInterval });
    if (plan.trial_days === 0) return rejected(409, 'INVALID_TRANSITION', { reason: 'plan_has_no_trial' });

    const tenant = await tx.selectFrom('tenants').select(['phone_e164']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    if (!tenant.phone_e164) {
      return rejected(422, 'VALIDATION_FAILED', { errors: [{ path: 'phone', code: 'required', message: 'business phone is required to start a trial' }] });
    }
    const grant = await tx
      .insertInto('trial_grants')
      .values({
        id: uuidv7(),
        email_hash: emailHash(await ownerEmail(tx, userId)),
        phone_hash: phoneHash(tenant.phone_e164),
        tenant_id: t.tenantId,
      })
      .onConflict((oc) => oc.doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!grant) return rejected(409, 'TRIAL_ALREADY_USED');

    const trialEndsAt = new Date(now.getTime() + plan.trial_days * 86_400_000);
    const subscription = await tx
      .insertInto('subscriptions')
      .values({
        id: uuidv7(),
        tenant_id: t.tenantId,
        plan_id: plan.id,
        status: 'trialing',
        billing_interval: body.billingInterval,
        price_minor: price,
        currency: plan.currency,
        trial_ends_at: trialEndsAt,
        current_period_start: now,
        current_period_end: trialEndsAt,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const moved = await transitionTenant(tx, {
      tenantId: t.tenantId,
      to: 'trial',
      trialEndsAt,
      reason: 'trial started',
      now,
      actor: { type: 'user', userId, membershipId: t.membershipId },
    });
    if (moved.kind === 'rejected') throw new Error(`unexpected transition rejection: ${moved.code}`);
    const updated = await tx.updateTable('tenants').set({ onboarding_step: 'loyalty' }).where('id', '=', t.tenantId).returningAll().executeTakeFirstOrThrow();
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'subscription.trial_started',
      targetType: 'subscription',
      targetId: subscription.id,
      metadata: { planCode: plan.code, billingInterval: body.billingInterval, trialEndsAt: trialEndsAt.toISOString() },
      ...meta,
    });
    return ok({
      tenant: toTenantView(updated),
      subscription: {
        id: subscription.id,
        planCode: plan.code,
        status: subscription.status,
        billingInterval: subscription.billing_interval,
        price: money(subscription.price_minor, subscription.currency),
        trialEndsAt: subscription.trial_ends_at,
        currentPeriodEnd: subscription.current_period_end,
      },
    });
  });
}
