import { z } from 'zod';

/** Request schemas for /api/v1/auth, /api/v1/me and /api/v1/platform/auth (plan §19.3). Strict objects. */
const email = z.email().max(254).transform((e) => e.trim().toLowerCase());
const password = z.string().min(1).max(128);
const locale = z.enum(['fr', 'ar', 'en']);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'invalid token format');
/** Either a 6-digit TOTP code or a recovery code "xxxxx-xxxxx". */
const secondFactor = z.string().trim().min(6).max(11);

export const RegisterBody = z.strictObject({
  email,
  password: z.string().min(1).max(128),
  fullName: z.string().trim().min(1).max(120),
  locale: locale.default('fr'),
});

export const TokenBody = z.strictObject({ token });
export const EmailBody = z.strictObject({ email });

export const LoginBody = z.strictObject({ email, password, totp: secondFactor.optional() });
export const PlatformLoginBody = z.strictObject({ email, password, totp: secondFactor });

export const ResetPasswordBody = z.strictObject({ token, password: z.string().min(1).max(128) });
export const ReauthBody = z.strictObject({ password, totp: secondFactor.optional() });

export const MfaEnableBody = z.strictObject({
  secret: z.string().regex(/^[A-Z2-7]{32}$/, 'invalid secret'),
  code: z.string().regex(/^\d{6}$/),
});
export const MfaDisableBody = z.strictObject({ password, code: secondFactor });

export const UpdateMeBody = z
  .strictObject({ fullName: z.string().trim().min(1).max(120).optional(), locale: locale.optional() })
  .refine((v) => v.fullName !== undefined || v.locale !== undefined, 'nothing to update');

export const ChangePasswordBody = z.strictObject({ currentPassword: password, newPassword: z.string().min(1).max(128) });

export const SessionIdParam = z.strictObject({ id: z.uuid() });
