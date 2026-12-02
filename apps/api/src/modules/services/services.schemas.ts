import { z } from 'zod';
import { LOCALES, MAX_MILLIMES } from '@lp/contracts';

/** Service requests (plan §13.8, §19.4). Price in tenant-currency minor units; duration informational. */
const AttributeValue = z.union([z.string().max(200), z.number(), z.boolean()]);
export const Attributes = z.record(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), AttributeValue.nullable());

export const PRICE_TYPES = ['fixed', 'from', 'variable', 'free'] as const;

const fields = {
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable(),
  priceType: z.enum(PRICE_TYPES),
  priceMinor: z.number().int().min(0).max(MAX_MILLIMES).nullable(),
  durationMinutes: z.number().int().min(1).max(1440).nullable(),
  status: z.enum(['active', 'archived']),
  displayOrder: z.number().int().min(0).max(10_000),
  staffMemberIds: z.array(z.uuid()).max(50),
  attributes: Attributes,
};

export const CreateServiceBody = z.strictObject({
  sourceTemplateId: z.uuid().optional(),
  name: fields.name,
  description: fields.description.optional(),
  priceType: fields.priceType.default('fixed'),
  priceMinor: fields.priceMinor.optional(),
  durationMinutes: fields.durationMinutes.optional(),
  status: fields.status.optional(),
  displayOrder: fields.displayOrder.optional(),
  staffMemberIds: fields.staffMemberIds.optional(),
  attributes: fields.attributes.optional(),
});
export type CreateServiceBody = z.infer<typeof CreateServiceBody>;

export const UpdateServiceBody = z
  .strictObject({
    name: fields.name.optional(),
    description: fields.description.optional(),
    priceType: fields.priceType.optional(),
    priceMinor: fields.priceMinor.optional(),
    durationMinutes: fields.durationMinutes.optional(),
    status: fields.status.optional(),
    displayOrder: fields.displayOrder.optional(),
    staffMemberIds: fields.staffMemberIds.optional(),
    attributes: fields.attributes.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'at least one field is required' });
export type UpdateServiceBody = z.infer<typeof UpdateServiceBody>;

export const ListServicesQuery = z.strictObject({
  status: z.enum(['active', 'archived']).optional(),
  locale: z.enum(LOCALES).default('fr'),
});

export const ServiceIdParam = z.strictObject({ slug: z.string(), id: z.uuid() });
export const AttributeValueParam = z.strictObject({ slug: z.string(), id: z.uuid(), definitionId: z.uuid() });

/** POST /t/{slug}/onboarding/services (plan §14.1 step 5). */
export const OnboardingServicesBody = z
  .strictObject({
    fromTemplates: z
      .array(
        z.strictObject({
          templateId: z.uuid(),
          name: fields.name.optional(),
          priceType: fields.priceType.optional(),
          priceMinor: fields.priceMinor.optional(),
          durationMinutes: fields.durationMinutes.optional(),
          attributes: fields.attributes.optional(),
        }),
      )
      .max(50)
      .default([]),
    custom: z.array(CreateServiceBody.omit({ sourceTemplateId: true, status: true, staffMemberIds: true })).max(50).default([]),
  })
  .refine((b) => b.fromTemplates.length + b.custom.length > 0, { message: 'at least one service is required' });
export type OnboardingServicesBody = z.infer<typeof OnboardingServicesBody>;
