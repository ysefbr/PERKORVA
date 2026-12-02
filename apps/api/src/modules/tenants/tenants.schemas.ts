import { z } from 'zod';
import { AddressSchema, BrandingColorsSchema, LOCALES, TenantSettingsPatchSchema } from '@lp/contracts';
import { httpsUrl, phoneE164, timeZone } from '../../core/validation/fields.js';

export const LocaleQuery = z.strictObject({ locale: z.enum(LOCALES).default('fr') });

/** PATCH /t/{slug} (plan §19.4). Strict: unknown fields are a 400. */
export const UpdateTenantBody = z
  .strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    legalName: z.string().trim().min(1).max(160).nullable().optional(),
    taxIdentifier: z.string().trim().min(1).max(40).nullable().optional(),
    contactEmail: z.email().max(254).nullable().optional(),
    phone: phoneE164().nullable().optional(),
    websiteUrl: httpsUrl.nullable().optional(),
    address: AddressSchema.nullable().optional(),
    timezone: timeZone.optional(),
    locale: z.enum(LOCALES).optional(),
    branding: BrandingColorsSchema.nullable().optional(),
    settings: TenantSettingsPatchSchema.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'at least one field is required' });
export type UpdateTenantBody = z.infer<typeof UpdateTenantBody>;
