import { z } from 'zod';
import { AddressSchema, OpeningHoursSchema } from '@lp/contracts';
import { phoneE164 } from '../../core/validation/fields.js';

const base = {
  name: z.string().trim().min(1).max(80),
  address: AddressSchema.nullable(),
  phone: phoneE164().nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  openingHours: OpeningHoursSchema.nullable(),
};

const bothOrNeither = (b: { latitude?: number | null | undefined; longitude?: number | null | undefined }) =>
  (b.latitude === undefined) === (b.longitude === undefined) && (b.latitude === null) === (b.longitude === null);

export const CreateBranchBody = z
  .strictObject({
    name: base.name,
    address: base.address.optional(),
    phone: base.phone.optional(),
    latitude: base.latitude.optional(),
    longitude: base.longitude.optional(),
    openingHours: base.openingHours.optional(),
  })
  .refine(bothOrNeither, { message: 'latitude and longitude go together', path: ['longitude'] });

export const UpdateBranchBody = z
  .strictObject({
    name: base.name.optional(),
    address: base.address.optional(),
    phone: base.phone.optional(),
    latitude: base.latitude.optional(),
    longitude: base.longitude.optional(),
    openingHours: base.openingHours.optional(),
    status: z.enum(['active', 'closed']).optional(),
  })
  .refine(bothOrNeither, { message: 'latitude and longitude go together', path: ['longitude'] })
  .refine((b) => Object.keys(b).length > 0, { message: 'at least one field is required' });

export const BranchIdParam = z.strictObject({ slug: z.string(), id: z.uuid() });

export type CreateBranchBody = z.infer<typeof CreateBranchBody>;
export type UpdateBranchBody = z.infer<typeof UpdateBranchBody>;
