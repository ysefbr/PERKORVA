import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { authenticate, cors, originGuard, requireSession } from './core/auth/middleware.js';
import { errorHandler, notFoundHandler } from './core/http/problem.js';
import { requestContext } from './core/http/request-context.js';
import { publicContactRouter, type ContactDeps } from './modules/contact/index.js';
import type { HttpMetrics } from './core/observability/http-metrics.js';
import { meRouter, platformAuthRouter, tenantAuthRouter } from './modules/auth/auth.routes.js';
import type { AuthDeps } from './modules/auth/auth.service.js';
import { publicCardRouter, publicJoinRouter } from './modules/card/index.js';
import { customersRouter, exportsRouter, qrRouter, type CustomerDeps } from './modules/customers/index.js';
import { branchesRouter } from './modules/branches/index.js';
import { categoryChangeRouter } from './modules/category-change/index.js';
import { loyaltyRouter } from './modules/loyalty/index.js';
import { analyticsRouter } from './modules/analytics/index.js';
import { onboardingServicesRouter, servicesRouter } from './modules/services/index.js';
import { invitationsRouter, membersRouter, publicInvitationsRouter, rosterRouter } from './modules/team/index.js';
import { categoriesRouter } from './modules/categories/index.js';
import { onboardingRouter, tenantOnboardingRouter } from './modules/onboarding/index.js';
import { plansRouter } from './modules/plans/index.js';
import { publicLogoRouter, tenantProfileRouter } from './modules/tenants/index.js';
import { resolveTenant } from './core/tenancy/index.js';
import { platformAdminRouter } from './modules/platform/platform.routes.js';
import type { PlatformDeps } from './modules/platform/common.js';
import { passkitRouter, walletDownloadRouter, walletStaffRouter, type WalletDeps } from './modules/wallet/index.js';
import { fakeGatewayRouter, FakeProvider, platformBillingRouter, tenantBillingRouter, webhooksRouter, type BillingDeps } from './modules/billing/index.js';

export type Surface = 'tenant' | 'platform';

export interface AppDeps {
  surface: Surface;
  logger: Logger;
  /** Readiness probe; resolves when the database answers. */
  ping: () => Promise<void>;
  /** Identity/session dependencies. Omitted only in tests that exercise the bare HTTP foundation. */
  auth?: AuthDeps;
  /** Customer credentials, storage and jobs (tenant surface, P5). */
  customers?: Omit<CustomerDeps, 'db'>;
  /** Subscriptions and billing (P9): tenant billing + webhooks, or the platform billing API. */
  billing?: Omit<BillingDeps, 'db'>;
  /** Platform administration (P10, admin-api only). */
  platform?: Omit<PlatformDeps, 'db' | 'email'>;
  /** Wallet passes (P11, tenant surface): card buttons, Apple downloads and web service, staff tab. */
  wallet?: Omit<WalletDeps, 'db'>;
  /** Request counters for the 5xx-rate and latency alerts (§27.4). */
  metrics?: HttpMetrics;
  /** Public website contact form (P15.4, tenant surface). */
  contact?: Omit<ContactDeps, 'db' | 'email'>;
  /** Number of trusted reverse-proxy hops (`trust proxy`). */
  trustProxyHops?: number;
}

/**
 * Builds the HTTP app for one surface (plan §3.1, §3.3, §4). SURFACE=tenant serves api.DOMAIN;
 * SURFACE=platform serves admin-api.DOMAIN and mounts ONLY /api/v1/platform/*.
 */
export function buildApp({ surface, logger, ping, auth, customers, billing, platform, wallet, metrics, contact, trustProxyHops }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxyHops ?? 1);

  app.use(requestContext(logger, metrics));
  app.use(
    helmet({
      strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    }),
  );
  const billingDeps: BillingDeps | undefined = auth && billing ? { ...billing, db: auth.db } : undefined;
  // Payment webhooks: raw body (signatures), no session, no CORS — mounted BEFORE the JSON parser (§15.6).
  if (surface === 'tenant' && billingDeps) {
    app.use('/webhooks/payments', webhooksRouter(billingDeps));
    if (billingDeps.provider instanceof FakeProvider) app.use('/dev/fake-gateway', fakeGatewayRouter(billingDeps, billingDeps.provider));
  }
  app.use(express.json({ limit: '100kb' }));

  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', surface });
  });

  app.get('/readyz', async (_req, res) => {
    try {
      await ping();
      res.json({ status: 'ready', surface, db: 'ok' });
    } catch (err) {
      logger.warn({ err }, 'readiness check failed');
      res.status(503).json({ status: 'not_ready', surface, db: 'unavailable' });
    }
  });

  if (auth) {
    if (auth.config.surface !== surface) throw new Error('auth config surface does not match app surface');
    const base = surface === 'platform' ? '/api/v1/platform' : '/api/v1';
    const customerDeps: CustomerDeps | undefined = surface === 'tenant' && customers ? { ...customers, db: auth.db } : undefined;
    const walletDeps: WalletDeps | undefined = surface === 'tenant' && wallet ? { ...wallet, db: auth.db } : undefined;
    // Public card API: bearer `Card` token, its own CORS, OUTSIDE the session chain (§4.4).
    if (customerDeps) app.use('/api/v1/public/card', publicCardRouter(customerDeps, walletDeps));
    // Wallet download tickets and Apple's PassKit web service: no cookies, no CORS (§4.4, §18.9).
    if (walletDeps) {
      app.use('/api/v1/public/wallet', walletDownloadRouter(walletDeps));
      app.use('/api/v1/wallet/apple', passkitRouter(walletDeps));
    }
    if (customerDeps) {
      app.use('/api/v1/public/join', publicJoinRouter(customerDeps));
      app.use('/api/v1/public/logo', publicLogoRouter(customerDeps.store, auth.db));
    }
    if (surface === 'tenant' && contact) app.use('/api/v1/public/contact', publicContactRouter({ ...contact, db: auth.db, email: auth.email }));
    // Session-cookie surfaces: credentialed CORS for one origin, exact-Origin guard, session loading.
    // Public card endpoints and webhooks (later phases) are mounted OUTSIDE this chain (§4.4).
    app.use(base, cors(auth.config), originGuard(auth.config), authenticate(auth.db, auth.config));
    if (surface === 'tenant') {
      app.use('/api/v1/auth', tenantAuthRouter(auth));
      app.use('/api/v1/me', meRouter(auth));
      app.use('/api/v1/categories', categoriesRouter(auth.db));
      app.use('/api/v1/plans', plansRouter(auth.db));
      app.use('/api/v1/onboarding', onboardingRouter(auth.db));
      app.use('/api/v1/invitations', publicInvitationsRouter(auth));
      // Tenant routes: the tenant comes from the session user's membership, never from the client (§5.2).
      const tenantRoutes = Router({ mergeParams: true });
      tenantRoutes.use('/onboarding/services', onboardingServicesRouter(auth.db));
      tenantRoutes.use('/onboarding', tenantOnboardingRouter(auth.db));
      tenantRoutes.use('/branches', branchesRouter(auth.db));
      tenantRoutes.use('/services', servicesRouter(auth.db));
      tenantRoutes.use('/staff-members', rosterRouter(auth));
      tenantRoutes.use('/members', membersRouter(auth));
      tenantRoutes.use('/invitations', invitationsRouter(auth));
      if (walletDeps) tenantRoutes.use('/customers/:id/wallet', walletStaffRouter(walletDeps));
      if (customerDeps) {
        tenantRoutes.use('/customers', customersRouter(customerDeps));
        tenantRoutes.use('/exports', exportsRouter(customerDeps));
        tenantRoutes.use('/qr', qrRouter(customerDeps));
      }
      tenantRoutes.use('/', loyaltyRouter(auth.db));
      tenantRoutes.use('/', analyticsRouter(auth.db));
      tenantRoutes.use('/', categoryChangeRouter(auth.db));
      tenantRoutes.use('/', tenantProfileRouter(auth.db, customerDeps?.store));
      if (billingDeps) tenantRoutes.use('/billing', tenantBillingRouter(billingDeps));
      app.use('/api/v1/t/:slug', requireSession, resolveTenant(auth.db), tenantRoutes);
    } else {
      app.use('/api/v1/platform/auth', platformAuthRouter(auth));
      if (billingDeps) app.use('/api/v1/platform', platformBillingRouter(billingDeps));
      if (platform) app.use('/api/v1/platform', platformAdminRouter({ ...platform, db: auth.db, email: auth.email }));
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
