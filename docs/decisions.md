# Decision register

Source of truth for decisions: `MULTI_SERVICE_LOYALTY_SAAS_DEVELOPMENT_PLAN_V2.1.md` §0.6 and §32.
This register records the **status** of each decision. Defaults from the plan apply to every open item.

| ID | Class | Decision | Status | Date | Recorded outcome |
| --- | --- | --- | --- | --- | --- |
| DEC-37 | A | MVP scope sign-off (§1.4–§1.6) | **Approved** | 2026-12-02 | MVP exactly as defined in V2.1 §1.4–§1.6: a loyalty platform, not a business-management system. Explicitly excluded from MVP implementation: appointment booking; POS and business payment processing; product inventory; vehicle management; membership management; prepaid packages; redeemable points wallet and reward catalog; multiple loyalty programs per business; native mobile apps; advanced marketing automation; all other items marked FUTURE in V2.1. Gate G0 passed. |
| DEC-35 | A | Amount override policy | **Approved** | 2026-12-02 | Any deviation from the server-suggested eligible amount requires a reason. Decreases allowed with `visits:create` plus a reason. Increases require `visits:amount_override` (owner and manager by default; never the `staff` role). Enforced by the backend; every override audited (§11.16). |
| DEC-36 | A | Review policy for declared amounts | **Approved** | 2026-12-02 | Points awarded immediately; no hold or pending-points state. Unusual amounts flagged for after-the-fact review. Owners and managers review with `visits:review` (accept or void), audited. Optional review threshold per loyalty program version. No platform-wide amount ceiling (§11.16). |
| CARD-RT | — | Customer card runtime vs. the 90 KB budget (§23.4) | **Approved** | 2026-12-03 | Preact (`preact/compat`) for `apps/card` only; the card code stays written against the React API, i18next (DEC-18) is kept, the dashboard keeps React. Initial card JS ≈ 52 KB gzip (ADR 0010). |
| DEC-01 | A | Existing codebase? | **Resolved** | 2026-12-02 | Greenfield. The repository contained only planning documents (`plan.md`, `BARBER_CLUB_DEVELOPMENT_PLAN_V2.md`, `MULTI_SERVICE_LOYALTY_SAAS_DEVELOPMENT_PLAN_V2.md`, `…_V2.1.md`); no source code, configuration or git history. Nothing was overwritten. |
| DEC-18 | A | i18n library | **Approved** | 2026-12-02 | `i18next` + `react-i18next`. |
| DEC-15 | A | Separate `admin-api` service | Open (default applied: yes) | 2026-12-03 | Built as `SURFACE=platform` with only `lp_platform` credentials (P2); P10 adds every platform screen on it (ADR 0013). |
| DEC-22 | A | Platform staff account separation | Open (default applied: enforced) | 2026-12-03 | Enforced at membership creation (P2) and when granting platform roles (`409 ACCOUNT_SEPARATION`, ADR 0013). |
| DEC-31 | A | Staff roster in MVP | Open (default applied: yes, optional per business) | 2026-12-03 | P4 built the roster as optional; a business works with the owner alone (ADR 0006). |
| DEC-26 | A | Owners may change category | Open (default applied: yes, §14.6) | 2026-12-02 | P3 started on the default (preview + re-auth, non-destructive). The endpoints land in P4 (§28), so this can still be changed before then. |
| DEC-16 | B | Upgrade timing | Open (default applied: new plan when the prorated invoice is paid) | 2026-12-03 | P9: upgrades within the same interval issue a prorated invoice (credit old, charge new, §15.2) and apply on payment; downgrades and interval changes apply at renewal after a usage check (ADR 0012). |
| DEC-12 / EXT-04 | C | Payment gateway | Open (manual payments only in production) | 2026-12-03 | P9 ships the provider-neutral `PaymentProvider`, webhook ingestion, verification job and reconciliation cron, exercised with a development-only fake gateway (`PAYMENT_PROVIDER=fake`, refused in production). Without a gateway, checkout offers bank transfer and gateway checkout answers `503 GATEWAY_UNAVAILABLE` (ADR 0012). |
| DEC-03 / EXT-05 | C | Legal entity; Tunisian tax and invoice rules | Open (hard block applied) | 2026-12-03 | Tax rules (`billing.tax_rules`) and the seller identity (`billing.seller`) are data. Until the rules are marked confirmed and the seller's legal name and tax identifier are set, production refuses to issue invoices (`409 TAX_RULES_UNCONFIRMED`); development and staging issue **specimen** invoices. Seed values (19 % VAT, 1.000 TND stamp duty, half-up rounding) are placeholders to confirm (ADR 0012). |
| DEC-25 | A | `per_amount` earning in MVP | Open (default applied: yes, behind flag) | 2026-12-03 | P6 built `per_amount` with the §11.16 controls. It stays behind the platform flag `loyalty.per_amount.enabled` (false by default); a plan's `earning_models` must also include it (ADR 0009). |

Class B and class C decisions remain open with the defaults in V2.1 §32.2–§32.3.

## Project-location note

The repository lives in `Desktop\barber` (inside OneDrive) at the owner's request. `node_modules` is excluded from git but not from OneDrive sync; if installs fail with `EPERM`, pause OneDrive sync for this folder.
