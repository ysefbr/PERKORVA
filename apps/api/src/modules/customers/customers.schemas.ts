import { z } from 'zod';
import { LOCALES } from '@lp/contracts';
import { phoneE164 } from '../../core/validation/fields.js';

/** Customer requests (plan §13.1–§13.7, §19.5). Customer fields are universal across categories. */
const CHANNELS = ['email', 'sms', 'whatsapp'] as const;
const email = z.email().max(254).transform((e) => e.trim().toLowerCase());

export const Consent = z
  .strictObject({ granted: z.boolean(), channels: z.array(z.enum(CHANNELS)).max(3).default([]) })
  .refine((c) => c.granted || c.channels.length === 0, { message: 'channels require consent', path: ['channels'] });

export const CreateCustomerBody = z
  .strictObject({
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().min(1).max(60).optional(),
    phone: phoneE164().optional(),
    /** DEC-21: the phone is required unless "no phone" is explicitly ticked. */
    noPhone: z.boolean().default(false),
    email: email.optional(),
    homeBranchId: z.uuid().optional(),
    preferredLocale: z.enum(LOCALES).optional(),
    marketingConsent: Consent,
  })
  .refine((b) => b.phone !== undefined || b.noPhone, { message: 'phone is required unless noPhone is set', path: ['phone'] })
  .refine((b) => !(b.phone && b.noPhone), { message: 'noPhone contradicts phone', path: ['noPhone'] });
export type CreateCustomerBody = z.infer<typeof CreateCustomerBody>;

export const UpdateCustomerBody = z
  .strictObject({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).nullable().optional(),
    phone: phoneE164().nullable().optional(),
    email: email.nullable().optional(),
    homeBranchId: z.uuid().nullable().optional(),
    preferredLocale: z.enum(LOCALES).nullable().optional(),
    marketingConsent: Consent.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'at least one field is required' });
export type UpdateCustomerBody = z.infer<typeof UpdateCustomerBody>;

export const ListCustomersQuery = z.strictObject({
  q: z.string().trim().min(1).max(80).optional(),
  status: z.enum(['active', 'deactivated', 'anonymized']).optional(),
  inactiveDays: z.coerce.number().int().min(1).max(3650).optional(),
  /** B-05 chip: customers with at least one available reward. */
  hasReward: z.enum(['true']).optional(),
  homeBranchId: z.uuid().optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  locale: z.enum(LOCALES).default('fr'),
});
export type ListCustomersQuery = z.infer<typeof ListCustomersQuery>;

export const IdParam = z.strictObject({ slug: z.string(), id: z.uuid() });
export const ReasonBody = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export const OptionalReasonBody = z.strictObject({ reason: z.string().trim().min(3).max(500).optional() });
export const AnonymizeBody = z.strictObject({ confirmFirstName: z.string().trim().min(1).max(60) });
export const RotateBody = z.strictObject({
  kinds: z.array(z.enum(['qr', 'card_link'])).min(1).max(2),
  reason: z.string().trim().min(3).max(500),
});
export const QrResolveBody = z.strictObject({ payload: z.string().max(2048) });
export const ExportBody = z.strictObject({
  filters: z.strictObject({ status: z.enum(['active', 'deactivated', 'anonymized']).optional() }).default({}),
});

export const LocaleQuery = z.object({ locale: z.enum(LOCALES).catch('fr') }).loose();
