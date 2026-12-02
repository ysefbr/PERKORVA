import { z } from 'zod';
import { LOCALES, SLUG } from '@lp/contracts';
import { phoneE164, timeZone } from '../../core/validation/fields.js';

/** POST /onboarding/tenants (plan §14.1 step 3, §19.4). */
export const CreateTenantBody = z.strictObject({
  categoryCode: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().regex(SLUG, { message: '3–40 characters: a–z, 0–9 and single hyphens' }),
  phone: phoneE164(),
  city: z.string().trim().min(1).max(80),
  timezone: timeZone.default('Africa/Tunis'),
  locale: z.enum(LOCALES).default('fr'),
});
export type CreateTenantBody = z.infer<typeof CreateTenantBody>;

export const SlugQuery = z.strictObject({ slug: z.string().trim().toLowerCase().max(64) });

/** POST /t/{slug}/onboarding/start-trial. */
export const StartTrialBody = z.strictObject({
  planCode: z.string().regex(/^[a-z0-9_]{2,40}$/),
  billingInterval: z.enum(['month', 'year']).default('month'),
});
export type StartTrialBody = z.infer<typeof StartTrialBody>;
