# Incident response

## 1. Triage (first 10 minutes)

1. **Acknowledge** the alert in the channel so nobody else starts in parallel; name one incident lead.
2. **Scope:** which surface (staff app, card, admin, API, worker), which businesses, since when? Check
   `/healthz` and `/readyz` of `api` and `admin-api`, the latest `ALERT` lines and Sentry.
3. **Severity:**
   - **SEV1:** visits cannot be recorded or cards do not load for many businesses; data exposure suspected.
   - **SEV2:** one feature down (wallet, emails, billing) or a single business affected.
   - **SEV3:** degraded performance, no data at risk.
4. **Recent change?** A deploy in the last hour is the first suspect: roll back (below) before debugging.

## 2. Mitigate

| Situation | Action |
| --- | --- |
| Bad backend deploy | Railway → service → Deployments → redeploy the previous deployment (api, admin-api, worker). Schema changes are expand/contract, so the previous version runs on the new schema |
| Bad front-end deploy | Vercel → project → Deployments → "Instant rollback" |
| Overload (`http_p95`) | Add an api replica (one 1-vCPU replica ≈ 250 requests/s, [load test](load-test.md)); check database CPU |
| Database unavailable | `/readyz` returns 503; processes keep running and reconnect when the database is back (idle-connection errors are logged, not fatal). Follow the provider's status page; consider PITR only for data loss, not for an outage |
| Suspected data exposure or key leak | SEV1. Preserve logs; rotate the affected key ([key rotation](key-rotation.md)); revoke sessions of affected accounts (admin → Users); involve the privacy contact (EXT-06) |
| Data corrupted by a bug | Stop the cause (rollback, disable the job). Restore to a **new** database ([restore drill](restore-drill.md)), compare and reconcile. Never overwrite production blindly |
| Maintenance needed | Admin → Configuration → `platform.maintenance_banner` (shown in the apps within a minute) |

## 3. Communicate

- Internal channel: status every 30 minutes for SEV1, every 2 hours for SEV2.
- Businesses: the maintenance banner, and email to affected owners for SEV1/SEV2 lasting more than an hour.
- Personal data breach: the privacy contact decides on INPDP notification (EXT-06); do not speculate publicly.

## 4. Close

- Confirm recovery: alerts quiet for 30 minutes, `/readyz` ok, queues drained (`queue_lag` absent).
- Write a short post-incident note within 5 working days: timeline, impact, root cause, what changes
  (tests, alerts, runbooks). Link it from the next ADR if a design changes.
