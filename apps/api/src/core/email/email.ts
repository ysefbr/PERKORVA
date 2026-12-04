import type { Logger } from 'pino';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderEmail, type TemplateKey } from './templates.js';

/**
 * Transactional email (plan §16). The real provider is decision DEC-13 / EXT-08; until then the
 * API uses `log` (development: the link is logged at debug level) or `capture` (tests).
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

/** Links carry tokens in the URL FRAGMENT so they never reach server or CDN logs (plan §4.4). */
export const tokenLink = (base: string, path: string, token: string): string =>
  `${base.replace(/\/$/, '')}${path}#token=${encodeURIComponent(token)}`;
