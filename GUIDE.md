# PERKORVA — Quick Guide

## What it is

PERKORVA is a multi-tenant loyalty SaaS for service businesses (barbers, salons and similar).
A business signs up, sets its loyalty rules, and gives customers a digital loyalty card
(web app + Apple/Google Wallet pass). Customers earn rewards for visits; the business tracks
everything from its dashboard.

| App | Who uses it | Dev URL |
|---|---|---|
| `apps/web` | Business owners and staff (dashboard) | http://localhost:5173 |
| `apps/card` | Customers (loyalty card PWA) | http://localhost:5175 |
| `apps/admin` | Platform admins (console, MFA required) | http://localhost:5174 |
| `apps/site` | Public website (fr / ar / en) | — |
| `apps/api` | Backend API + background worker | http://localhost:3000 |

## How to run it locally

Requirements: Node 22+, Docker Desktop.

```sh
npm install
npm run db:up                 # start PostgreSQL
cp .env.example .env          # dev credentials
DATABASE_URL_OWNER=postgres://lp_owner:dev_owner_pw@localhost:54329/loyalty npm run db:migrate

npm run dev:api               # API
npm run dev:worker -w @lp/api # background jobs (emails, wallet passes, billing)
npm run dev:web               # business dashboard
npm run dev:card              # customer card
```

Optional — platform console: `npm run dev:platform -w @lp/api` then `npm run dev -w @lp/admin`
(uses `.env.platform`; create an admin with `npm run create-platform-admin -w @lp/api`, see README).

## Test accounts

With the database migrated and the API running (`npm run dev:api`), create demo accounts with:

```sh
npm run seed:demo
```

| Account | Where | Login |
|---|---|---|
| Platform admin (super admin) | http://localhost:5174 | `admin@demo.perkorva.test` / `Perkorva-Demo-2026!` + TOTP code |
| Business owner ("Demo Barber", slug `demo-barber`) | http://localhost:5173 | `owner@demo.perkorva.test` / `Perkorva-Demo-2026!` |
| Customer "Nour" (`+21620000002`) | card link (no password) | http://localhost:5175/c/ct1_M1zk-oYY5taTCqAhX3lRO3chhBl5kNnh8UTim9yjCUI |

**Admin TOTP** (add to Google Authenticator / Authy, or scan the URI):

- Secret: `ZZODDCKTXUC2Z644U3V4JMK3R7AFKPAC`
- URI: `otpauth://totp/PERKORVA:admin%40demo.perkorva.test?issuer=PERKORVA&secret=ZZODDCKTXUC2Z644U3V4JMK3R7AFKPAC&algorithm=SHA1&digits=6&period=30`
- Recovery codes: `npz5m-p5pcp`, `myhr3-f7utv`, `aka67-drrr4`, `huccw-g4chk`, `scg5v-dsks8`,
  `takzg-fjca9`, `dvb8v-gmd8a`, `uc53u-kc3u8`, `rb988-ypdn7`, `nzayq-m9qbt`

> The card link and TOTP secret above belong to the current local database. If the database is reset
> and `npm run seed:demo` is run again, new values are generated: check `.data/demo-accounts.json`.

The business is on a Pro trial, with a "Haircut" service and an active loyalty program (8 visits = free haircut).
New customers can join at http://localhost:5175/j/demo-barber.

The admin's TOTP secret, recovery codes and the customer's card link are saved to `.data/demo-accounts.json`
(git-ignored). Add the `otpauthUri` to an authenticator app to get the admin's 6-digit code.
Running the command again skips accounts that already exist. Development only.

## How to use it

1. **Business:** open the dashboard, sign up, set up your loyalty program, and print the "Join" poster (QR code).
2. **Customer:** scans the QR, joins, and gets a card (`/c/<token>`), optionally added to Apple/Google Wallet.
3. **Staff:** record visits from the dashboard; points and rewards update on the customer's card.
4. **Platform admin:** manages businesses, approvals, support and configuration from the admin console.

## Testing

```sh
npm test            # unit tests
npm run test:db     # database tests
npm run test:e2e    # browser tests (Playwright)
```

More detail: [README.md](README.md) · decisions in [docs/decisions.md](docs/decisions.md) · runbooks in [docs/runbooks/](docs/runbooks/).
