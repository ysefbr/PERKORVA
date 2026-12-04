import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { z } from 'zod';

/**
 * Phone input → E.164 (plan §13.1). National numbers are read in the tenant's country (default TN).
 * libphonenumber-js is the dependency for this (justified in ADR 0005): hand-written rules miss
 * carrier ranges and length rules.
 */
export const phoneE164 = (country: CountryCode = 'TN') =>
  z
    .string()
    .trim()
    .min(4)
    .max(32)
    .transform((value, ctx) => {
      const parsed = parsePhoneNumberFromString(value, country);
      if (!parsed?.isValid()) {
        ctx.addIssue({ code: 'custom', message: 'invalid phone number' });
        return z.NEVER;
      }
      return parsed.number as string;
    });

const ZONES = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);
export const timeZone = z.string().refine((tz) => ZONES.has(tz), { message: 'unknown IANA time zone' });

export const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(200);

/**
 * A date from a query string (filters, report ranges): any ISO date or date-time, limited to years
 * 1970–9999. `z.coerce.date()` alone accepts extended years such as `-089414-11-13`, which PostgreSQL
 * rejects with an error instead of a 400 (found by the P13 fuzz test).
 */
export const queryDate = z.coerce
  .date()
  .refine((d) => d.getUTCFullYear() >= 1970 && d.getUTCFullYear() <= 9999, { message: 'date out of range (1970–9999)' });
