# ADR 0006 — Phase 4 services, team and category change

- Status: accepted
- Date: 2026-12-03
- Plan references: §10.5, §13.8–§13.10, §14.1, §14.6, §15.8, §19.3, §19.4, §26.16

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | DEC-31 | Default applied: the staff roster is in the MVP and optional per business | Class A decision with no recorded answer; the plan's default |
| 2 | Migration | `0007_services_staff` holds `staff_members`, `services`, `service_staff`, `service_attribute_values` **and `idempotency_keys`** (plan: §9.8, P6) | The category-change confirm (P4) is the first endpoint that needs an idempotency key (IK) |
| 3 | Onboarding services allowance | While `pending`, onboarding may create up to the **smallest `services_limit` of the active public plans** (30 with the seed) | Pending tenants have no entitlements (ADR 0005 #6), but §14.1 puts services before the plan step. Any plan chosen afterwards accommodates these services |
| 4 | Required attributes | Validated on creation and on **every** later edit of a service. Services already missing a value are only flagged (`detailsIncomplete`) | §14.6: "not enforced retroactively; the next edit requires them" |
| 5 | Hidden attribute values | Values whose definition is not active (another category, or the `service_attributes` capability is off) are returned read-only in `previousCategoryAttributes`. Only the owner can delete them, through the explicit DELETE endpoint, and the deletion is audited | §14.6 "preserve and hide" |
| 6 | Preview hash | SHA-256 over a **locale-independent** basis: category codes, service count, hidden, restored and missing definition ids with counts, capability changes, loyalty template ids. Canonical JSON (sorted keys) | The confirm must recompute the same hash whatever language the preview was shown in |
| 7 | Capability blocking | `registerCapabilityDataCheck(capability, hasData)` registry. It is empty in the MVP because there are no extension modules | §14.6 blocking rule; the test registers a fake check |
| 8 | Same category | Preview or confirm to the current category → `409 INVALID_TRANSITION {reason: "same_category"}` | `tenant_category_history` forbids from = to |
| 9 | Re-auth scope | Members: re-auth for role changes to or from owner and for **granting** extra permissions. Invitations: re-auth for inviting an owner. Category change: always | §6.4 rule 2 |
| 10 | Invitation accept | A signed-in invitee must match the invited email (`EMAIL_MISMATCH`) and send the CSRF token. Without a session, an existing account gets `401 UNAUTHENTICATED {reason: "sign_in_required"}`; otherwise `fullName` + `password` create an account whose email counts as verified. A removed member is re-activated on the same membership row | §19.3. The token proves control of the mailbox. `(tenant_id, user_id)` is unique |
| 11 | Re-inviting an address | A new invitation for an address with a pending one revokes the old one | `invitations_pending_email` allows one pending invitation per address |
| 12 | `POST /invitations/inspect` | New public endpoint (token in the body) returning the business name, category icon, role, email and `accountExists` | B-01 "Accept invitation shows business name, category icon and role" needs it |
| 13 | Error codes | `SERVICE_NOT_FOUND`, `STAFF_MEMBER_NOT_FOUND`, `INVITATION_NOT_FOUND` (404) added | §19.4 lists `404` without a code |
| 14 | Category history | `GET /t/{slug}/category-change/history` added | B-17 shows the change history |
| 15 | Deferred | `SERVICE_IN_ACTIVE_REWARD` and the loyalty section of the preview (P6); `wallet.tenant_changed` (P7); the platform path for category change (P12, admin) | Depend on later tables |
