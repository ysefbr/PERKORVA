import { z } from 'zod';
import { GRANTABLE_PERMISSIONS, LOCALES, TENANT_ROLES } from '@lp/contracts';

/** Team: members, invitations and the staff roster (plan §13.10, §19.4, B-15). */
export const IdParam = z.strictObject({ slug: z.string(), id: z.uuid() });

export const UpdateMemberBody = z
  .strictObject({
    role: z.enum(TENANT_ROLES).optional(),
    status: z.enum(['active', 'suspended']).optional(),
    branchIds: z.array(z.uuid()).max(50).optional(),
    extraPermissions: z.array(z.enum(GRANTABLE_PERMISSIONS)).max(GRANTABLE_PERMISSIONS.length).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'at least one field is required' });
export type UpdateMemberBody = z.infer<typeof UpdateMemberBody>;

const email = z.email().max(254).transform((e) => e.trim().toLowerCase());

export const CreateInvitationBody = z.strictObject({
  email,
  role: z.enum(TENANT_ROLES),
  branchIds: z.array(z.uuid()).max(50).default([]),
  createStaffProfile: z.boolean().default(true),
});
export type CreateInvitationBody = z.infer<typeof CreateInvitationBody>;

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'invalid token format');
export const InspectInvitationBody = z.strictObject({ token, locale: z.enum(LOCALES).default('fr') });
export const AcceptInvitationBody = z.strictObject({
  token,
  fullName: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(1).max(128).optional(),
  locale: z.enum(LOCALES).default('fr'),
});
export type AcceptInvitationBody = z.infer<typeof AcceptInvitationBody>;

export const RosterQuery = z.strictObject({ status: z.enum(['active', 'inactive']).optional() });

export const CreateStaffMemberBody = z.strictObject({
  displayName: z.string().trim().min(1).max(80),
  title: z.string().trim().max(60).nullable().optional(),
  membershipId: z.uuid().nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  displayOrder: z.number().int().min(0).max(10_000).optional(),
  serviceIds: z.array(z.uuid()).max(200).optional(),
});
export type CreateStaffMemberBody = z.infer<typeof CreateStaffMemberBody>;

export const UpdateStaffMemberBody = CreateStaffMemberBody.partial().refine((b) => Object.keys(b).length > 0, {
  message: 'at least one field is required',
});
export type UpdateStaffMemberBody = z.infer<typeof UpdateStaffMemberBody>;
