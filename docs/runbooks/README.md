# Runbooks

Operational procedures (plan §27.4). Each runbook states when to use it, the steps, and how to check
the result. Commands assume the production environment variables live in the hosting secret store; never
paste secrets into tickets or chat.

| Runbook | Use it when |
| --- | --- |
| [Incident response](incident-response.md) | Anything user-visible is broken or an alert fires and you are unsure which runbook applies |
| [Alerts](alerts.md) | An `ALERT <code>` line or Sentry alert arrived: what it means and what to do first |
| [Backups and restore drill](restore-drill.md) | Daily backups, the monthly automated restore check, the quarterly manual drill, PITR, restoring after a data incident |
| [Key rotation](key-rotation.md) | Rotating the token pepper, the QR derivation key or the MFA encryption key (scheduled or after a suspected leak) |
| [Apple certificate renewal](apple-certificate-renewal.md) | The Pass Type ID certificate expires within 30 days (`certificate_expiring`) |
| [Tenant purge](tenant-purge.md) | Deleting an archived business's operational data (two-person rule) |
| [Payment provider outage](payment-provider-outage.md) | The gateway is down, webhooks stop, or payments go `needs_review` / unmatched |
| [Wallet provider outage](wallet-provider-outage.md) | Apple or Google Wallet calls fail, passes stop updating, dead letters grow |
| [Deadlock investigation](deadlock-investigation.md) | A `deadlocks` alert fired |
| [Public website](public-website.md) | Deploying the site, plan or category changes, contact form problems |
| [Load test](load-test.md) | Before launch and after changes to hot paths: the k6 run and how to read it |

Related: [ADR 0016](../adr/0016-phase-13-hardening.md) (Phase 13 decisions), [security assessment](../security/pre-pentest-assessment.md).
