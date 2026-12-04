# Public website

Static pages in `apps/site` (ADR 0017), hosted as a fourth Vercel project (root directory `apps/site`).

## Build settings (Vercel project)

| Variable | Value |
| --- | --- |
| `SITE_API_URL` | `https://api.DOMAIN` (build only: plans and categories snapshot; required in production) |
| `SITE_URL` | `https://DOMAIN` |
| `VITE_APP_URL` | `https://app.DOMAIN` (sign-up and sign-in links) |
| `VITE_API_URL` | `https://api.DOMAIN` (contact form) |
| `VITE_APP_ENV` | `production` only on the production project (anything else = noindex) |
| `VITE_TURNSTILE_SITE_KEY`, `VITE_SENTRY_DSN` | Public keys |
| `PRODUCT_NAME`, `SITE_CONTACT_EMAIL`, `SITE_WHATSAPP` | DEC-24, DEC-39 |
| `SITE_WALLETS` | `on` only when Apple/Google Wallet are enabled in production (P11 flags) |

Build command `npm run build -w @lp/site`, output directory `apps/site/dist`. Generate `apps/site/vercel.json`
once the domain is known: `node scripts/security-headers.mjs --domain DOMAIN` (add `--prefix staging-` for
the staging project, which also sends `X-Robots-Tag: noindex`).

API side: `SITE_ORIGIN=https://DOMAIN` and `CONTACT_INBOX=sales@…` on the api (and `SITE_ORIGIN` on the
worker for email footers). Staff and card apps: `VITE_SITE_URL=https://DOMAIN` for the legal links.

## When a plan or a category changes

Prices and categories are a snapshot taken at build time. After a plan change (A-05) or a new or renamed
category (A-02), trigger the site's Vercel deploy hook (Vercel → project → Settings → Git → Deploy Hooks).
Check `/fr/pricing/` afterwards. The browser test compares prices with `GET /plans` on every main build.

## Contact form problems

- `503 CONTACT_UNAVAILABLE`: `CONTACT_INBOX` unset or the email provider failed — the page shows the direct
  email and WhatsApp contacts. See the email provider (DEC-13) and the api logs (`contact email failed`).
- Many `429 RATE_LIMITED`: one address sent more than 5 messages in an hour or 20 in a day.
