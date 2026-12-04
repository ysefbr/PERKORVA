# Tenant purge (two-person rule)

Plan §8 and A-14. Deletes a business's **operational** data after it has been archived for 90 days
(`lifecycle.archive_to_purge_days`). Irreversible except by restoring a backup.

**Kept:** the tenant row (name, legal and billing identity), subscriptions, invoices, payments, refunds,
usage records, category history and audit logs (accounting and legal retention, DEC-20).
**Deleted:** customers and credentials, loyalty programs, cycles, ledger, visits, rewards, services,
staff, branches, wallet passes and registrations, notifications, exports; contact fields are cleared.

## Steps

1. **Requester** (platform super admin): admin → Businesses → the archived business → Purge → request,
   with the reason (customer request, contract end, …). The button is disabled until 90 days after archiving.
2. **Approver** (a *different* super admin): admin → Approvals → approve within 24 hours (requests
   expire). TOTP re-authentication is required for both people.
3. **Executor** (either of them): run the approved purge from the same screen. It executes
   `purge_tenant_operational_data(tenant, approval, executor)` in one statement and sets `purged_at`.
4. **Check:** the business detail shows "Purged" with the date; audit log shows `platform.tenant_purged`
   with the requester and approver and the deleted row counts; the business's card links answer `410 PROGRAM_ENDED`.
5. Backups still contain the data until they expire (12 months for monthly copies). If the purge is a
   data-subject erasure request, tell the requester that backups expire on that schedule (EXT-06 wording).
