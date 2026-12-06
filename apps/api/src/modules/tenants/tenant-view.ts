import type { Selectable } from 'kysely';
import { DEFAULT_TENANT_SETTINGS, TenantSettingsV2Schema, type TenantSettingsV2 } from '@lp/contracts';
import type { TenantsTable } from '../../core/db/schema.js';
import { logoUrlFor } from './logo.js';

export type TenantRow = Selectable<TenantsTable>;

/** Stored settings merged over the V2 defaults; an unreadable document falls back to the defaults. */
export function readSettings(raw: unknown): TenantSettingsV2 {
  const merged = { ...DEFAULT_TENANT_SETTINGS, ...(typeof raw === 'object' && raw !== null ? raw : {}), schemaVersion: 2 };
  const parsed = TenantSettingsV2Schema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_TENANT_SETTINGS;
}

export function toTenantView(t: TenantRow) {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    legalName: t.legal_name,
    taxIdentifier: t.tax_identifier,
    contactEmail: t.contact_email,
    status: t.status,
    trialEndsAt: t.trial_ends_at,
    graceEndsAt: t.grace_ends_at,
    countryCode: t.country_code,
    currency: t.currency,
    timezone: t.timezone,
    locale: t.locale,
    phone: t.phone_e164,
    websiteUrl: t.website_url,
    address: t.address,
    branding: {
      ...t.branding,
      logoUrl: logoUrlFor(t.branding, t.id),
    },
    onboardingStep: t.onboarding_step,
    createdAt: t.created_at,
  };
}
export type TenantView = ReturnType<typeof toTenantView>;
