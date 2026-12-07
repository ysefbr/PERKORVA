import { pino, type Logger } from 'pino';

/**
 * Structured JSON logs with PII and secret redaction (plan §25 baseline, §27.4).
 * Tokens, cookies, Authorization headers, passwords, phones and emails never reach log output.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.token',
  '*.cardToken',
  '*.qrValue',
  '*.payload',
  '*.phone',
  '*.phoneE164',
  'email',
  '*.email',
  '*.pushToken',
  'otpauthUri',
  '*.otpauthUri',
  'recoveryCodes',
  '*.recoveryCodes',
] as const;

export function createLogger(level: string, base: Record<string, unknown> = {}): Logger {
  return pino({
    level,
    base,
    redact: { paths: [...REDACT_PATHS], censor: '[redacted]' },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
