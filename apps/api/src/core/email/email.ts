import type { Logger } from 'pino';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderEmail, type TemplateKey } from './templates.js';

/**
 * Transactional email (plan §16). Supports `resend` (production SMTP/API provider), `log`
 * (development: logs the link at debug level), `file` (dev/e2e outbox), and `capture` (tests).
 */
export interface EmailMessage {
  to: string;
  template: TemplateKey;
  locale: 'fr' | 'ar' | 'en';
  link: string;
  /** Template variables (e.g. the business name of an invitation). */
  params?: Record<string, string>;
  /** Reply-To header (contact requests: the visitor's address). */
  replyTo?: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export class CaptureEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
  lastTo(email: string): EmailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to.toLowerCase() === email.toLowerCase());
  }
}

export class LogEmailSender implements EmailSender {
  constructor(private readonly logger: Logger) {}
  async send(message: EmailMessage): Promise<void> {
    // Debug level only: the link contains a single-use token.
    const rendered = renderEmail(message.template, message.locale, message.link, message.params);
    this.logger.debug({ template: message.template, locale: message.locale, devLink: message.link, subject: rendered.subject, text: rendered.text }, 'email (log mode)');
    this.logger.info({ template: message.template, subject: rendered.subject }, 'email queued (log mode)');
  }
}

/** Development and browser tests: one JSON line per message (refused in staging and production). */
export class FileEmailSender implements EmailSender {
  private readonly file: string;
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, 'outbox.jsonl');
  }
  async send(message: EmailMessage): Promise<void> {
    const rendered = renderEmail(message.template, message.locale, message.link, message.params);
    appendFileSync(this.file, JSON.stringify({ ...message, subject: rendered.subject, at: new Date().toISOString() }) + '\n');
  }
}

export interface ResendConfig {
  apiKey: string;
  from: string;
  origin?: string;
  logger?: Logger;
  timeoutMs?: number;
}

/** Sends transactional emails via the Resend REST API (`POST /emails`). */
export class ResendEmailSender implements EmailSender {
  private readonly endpoint: string;
  private readonly apiKey: string;
  private readonly from: string;
  private readonly logger: Logger | undefined;
  private readonly timeoutMs: number;

  constructor(cfg: ResendConfig) {
    this.endpoint = `${(cfg.origin ?? 'https://api.resend.com').replace(/\/$/, '')}/emails`;
    this.apiKey = cfg.apiKey;
    this.from = cfg.from;
    this.logger = cfg.logger;
    this.timeoutMs = cfg.timeoutMs ?? 10_000;
  }

  async send(message: EmailMessage): Promise<void> {
    const rendered = renderEmail(message.template, message.locale, message.link, message.params);
    const body = {
      from: this.from,
      to: [message.to],
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
    };
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend email failed (${res.status}): ${detail}`);
    }
    const data = (await res.json().catch(() => null)) as { id?: string } | null;
    this.logger?.info({ template: message.template, locale: message.locale, resendId: data?.id }, 'email sent via resend');
  }
}

export interface EmailSenderEnv {
  EMAIL_MODE: 'log' | 'capture' | 'file' | 'resend';
  EMAIL_OUTBOX_DIR: string;
  RESEND_API_KEY?: string | undefined;
  EMAIL_FROM?: string | undefined;
  RESEND_API_ORIGIN?: string | undefined;
}

export function emailSenderFromEnv(env: EmailSenderEnv, logger: Logger): EmailSender {
  if (env.EMAIL_MODE === 'capture') return new CaptureEmailSender();
  if (env.EMAIL_MODE === 'file') return new FileEmailSender(env.EMAIL_OUTBOX_DIR);
  if (env.EMAIL_MODE === 'resend') {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      throw new Error('RESEND_API_KEY and EMAIL_FROM are required when EMAIL_MODE=resend');
    }
    return new ResendEmailSender({
      apiKey: env.RESEND_API_KEY,
      from: env.EMAIL_FROM,
      ...(env.RESEND_API_ORIGIN ? { origin: env.RESEND_API_ORIGIN } : {}),
      logger,
    });
  }
  return new LogEmailSender(logger);
}

/** Links carry tokens in the URL FRAGMENT so they never reach server or CDN logs (plan §4.4). */
export const tokenLink = (base: string, path: string, token: string): string =>
  `${base.replace(/\/$/, '')}${path}#token=${encodeURIComponent(token)}`;
