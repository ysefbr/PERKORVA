import { createServer } from 'node:http';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CaptureEmailSender, emailSenderFromEnv, FileEmailSender, LogEmailSender, ResendEmailSender } from '../../src/core/email/email.js';

describe('ResendEmailSender', () => {
  let port = 0;
  let server: ReturnType<typeof createServer>;
  let nextStatus = 200;
  let nextBody = JSON.stringify({ id: 'email_123' });
  let lastRequest: { method?: string | undefined; url?: string | undefined; auth?: string | undefined; body?: Record<string, unknown> | undefined } = {};

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        lastRequest = {
          method: req.method,
          url: req.url,
          auth: String(req.headers.authorization ?? ''),
          body: raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined,
        };
        res.writeHead(nextStatus, { 'content-type': 'application/json' }).end(nextBody);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    port = (server.address() as { port: number }).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('posts rendered subject, text, html, and reply_to to Resend /emails', async () => {
    nextStatus = 200;
    nextBody = JSON.stringify({ id: 'email_abc' });
    const sender = new ResendEmailSender({
      apiKey: 're_test_key',
      from: 'PERKORVA <noreply@perkorva.test>',
      origin: `http://127.0.0.1:${port}`,
      logger: pino({ level: 'silent' }),
    });

    await sender.send({
      to: 'owner@salon.test',
      replyTo: 'visitor@salon.test',
      template: 'contact_request',
      locale: 'en',
      link: '',
      params: {
        name: 'Ali',
        businessName: 'Atelier Ali',
        category: 'barbershop',
        phone: '+21620000001',
        email: 'visitor@salon.test',
        locale: 'en',
        message: 'Hello!',
      },
    });

    expect(lastRequest.method).toBe('POST');
    expect(lastRequest.url).toBe('/emails');
    expect(lastRequest.auth).toBe('Bearer re_test_key');
    expect(lastRequest.body).toMatchObject({
      from: 'PERKORVA <noreply@perkorva.test>',
      to: ['owner@salon.test'],
      reply_to: 'visitor@salon.test',
      subject: 'Contact request — Atelier Ali',
    });
    expect(String(lastRequest.body?.text)).toContain('Atelier Ali');
    expect(String(lastRequest.body?.html)).toContain('Atelier Ali');
  });

  it('omits reply_to when replyTo is not set and throws on Resend API errors', async () => {
    const sender = new ResendEmailSender({
      apiKey: 're_test_key',
      from: 'noreply@perkorva.test',
      origin: `http://127.0.0.1:${port}`,
    });

    nextStatus = 200;
    await sender.send({
      to: 'user@example.com',
      template: 'email_verify',
      locale: 'fr',
      link: 'https://app.perkorva.test/verify-email#token=abc',
    });
    expect(lastRequest.body).not.toHaveProperty('reply_to');

    nextStatus = 422;
    nextBody = JSON.stringify({ name: 'validation_error', message: 'Domain not verified' });
    await expect(
      sender.send({
        to: 'user@example.com',
        template: 'email_verify',
        locale: 'en',
        link: 'https://app.perkorva.test/verify-email#token=abc',
      }),
    ).rejects.toThrow(/Resend email failed \(422\): .*Domain not verified/);
  });
});

describe('emailSenderFromEnv', () => {
  const logger = pino({ level: 'silent' });

  it('selects log, capture, file, and resend adapters from EMAIL_MODE', () => {
    expect(emailSenderFromEnv({ EMAIL_MODE: 'log', EMAIL_OUTBOX_DIR: '.data/outbox' }, logger)).toBeInstanceOf(LogEmailSender);
    expect(emailSenderFromEnv({ EMAIL_MODE: 'capture', EMAIL_OUTBOX_DIR: '.data/outbox' }, logger)).toBeInstanceOf(CaptureEmailSender);
    expect(emailSenderFromEnv({ EMAIL_MODE: 'file', EMAIL_OUTBOX_DIR: '.data/test-outbox' }, logger)).toBeInstanceOf(FileEmailSender);
    expect(
      emailSenderFromEnv(
        { EMAIL_MODE: 'resend', EMAIL_OUTBOX_DIR: '.data/outbox', RESEND_API_KEY: 're_123', EMAIL_FROM: 'noreply@perkorva.test' },
        logger,
      ),
    ).toBeInstanceOf(ResendEmailSender);
  });

  it('throws if EMAIL_MODE=resend without RESEND_API_KEY or EMAIL_FROM', () => {
    expect(() => emailSenderFromEnv({ EMAIL_MODE: 'resend', EMAIL_OUTBOX_DIR: '.data/outbox' }, logger)).toThrow(
      /RESEND_API_KEY and EMAIL_FROM are required/,
    );
  });
});
