# ADR 0001 — Record architecture decisions

- Status: accepted
- Date: 2026-12-02

## Context

`MULTI_SERVICE_LOYALTY_SAAS_DEVELOPMENT_PLAN_V2.1.md` is the implementation blueprint. It marks engineering choices as **[REC]**, which may be changed only through a recorded ADR, and lists spikes whose outcome must be written down (§28 P1).

## Decision

- Every deviation from a **[REC]** item, every spike outcome and every new dependency outside the plan's stack (§2) is recorded as an ADR in `docs/adr/NNNN-title.md`.
- Product-owner decisions (`DEC-nn`) are tracked in `docs/decisions.md`, not as ADRs.

## Consequences

The plan stays the single source of truth. ADRs explain where and why the implementation differs.
