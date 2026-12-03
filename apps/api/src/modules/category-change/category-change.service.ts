import { sql, type Kysely, type Transaction } from "kysely";
import {
  formatReward,
  ok,
  pickLocalized,
  rejected,
  type AppLocale,
  type Outcome,
} from "@lp/contracts";
import { recordAudit } from "../../core/audit/audit.js";
import { canonicalHash } from "../../core/crypto/canonical.js";
import type { Database, Localized } from "../../core/db/schema.js";
import { withTenantTx } from "../../core/db/tenant-tx.js";
import { idempotent } from "../../core/idempotency/idempotency.js";
import { uuidv7 } from "../../core/ids.js";
import {
  effectiveCapabilities,
  isOutcome,
  lockTenant,
  type TenantContext,
} from "../../core/tenancy/index.js";
import { activeDefinitions, referencedDefinitions } from "../services/index.js";
import { walletTenantChanged } from '../../core/events/wallet-signals.js';

/**
 * Category change (plan §14.6, DEC-26): preview → confirm with the preview hash. Non-destructive:
 * only `tenants.category_id` changes. Attribute values of the old category stay stored and hidden;
 * services, roster, settings and (from P6) loyalty data are untouched.
 */
type Tx = Transaction<Database>;

/**
 * Extension modules that hold data block losing their capability (§14.6 "Capabilities"). MVP ships no
 * extension modules, so the registry is empty; modules register a check when they arrive.
 */
const dataChecks = new Map<
  string,
  (tx: Tx, tenantId: string) => Promise<boolean>
>();
export function registerCapabilityDataCheck(
  capability: string,
  hasData: (tx: Tx, tenantId: string) => Promise<boolean>,
): () => void {
  dataChecks.set(capability, hasData);
  return () => dataChecks.delete(capability);
}

interface CategoryRow {
  id: string;
  code: string;
  name: Localized;
  icon_key: string;
  default_unit_label_singular: Localized;
  default_unit_label_plural: Localized;
}

const categoryColumns = [
  "id",
  "code",
  "name",
  "icon_key",
  "default_unit_label_singular",
  "default_unit_label_plural",
] as const;

/** Hidden and retired categories are not selectable by owners; platform admins may for support (§14.6 "Not allowed"). */
async function targetCategory(
  tx: Tx,
  code: string,
  allowNonActive = false,
): Promise<CategoryRow | undefined> {
  let q = tx
    .selectFrom("business_categories")
    .select(categoryColumns)
    .where("code", "=", code);
  if (!allowNonActive) q = q.where("status", "=", "active");
  return q.executeTakeFirst();
}

interface AttributeImpact {
  definitionId: string;
  key: string;
  label: Localized;
  serviceCount: number;
}

/** Everything the preview shows. `basis` is locale-independent and is what the hash covers. */
async function computeImpact(tx: Tx, tenantId: string, to: CategoryRow) {
  const tenant = await tx
    .selectFrom("tenants")
    .select(["category_id", "name", "branding"])
    .where("id", "=", tenantId)
    .executeTakeFirstOrThrow();
  const from = await tx
    .selectFrom("business_categories")
    .select(categoryColumns)
    .where("id", "=", tenant.category_id)
    .executeTakeFirstOrThrow();

  const [
    fromDefs,
    toDefs,
    referenced,
    valueCounts,
    services,
    liveServices,
    serviceTemplates,
    loyaltyTemplates,
    fromCaps,
    toCaps,
  ] = await Promise.all([
    activeDefinitions(tx, tenantId, from.id),
    activeDefinitions(tx, tenantId, to.id),
    referencedDefinitions(tx, tenantId),
    tx
      .selectFrom("service_attribute_values")
      .select([
        "definition_id",
        sql<number>`count(distinct service_id)::int`.as("n"),
      ])
      .where("tenant_id", "=", tenantId)
      .groupBy("definition_id")
      .execute(),
    tx
      .selectFrom("services")
      .select(sql<number>`count(*)::int`.as("n"))
      .where("tenant_id", "=", tenantId)
      .executeTakeFirstOrThrow(),
    tx
      .selectFrom("services")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("status", "=", "active")
      .execute(),
    tx
      .selectFrom("category_service_templates")
      .select(sql<number>`count(*)::int`.as("n"))
      .where("category_id", "=", to.id)
      .executeTakeFirstOrThrow(),
    tx
      .selectFrom("category_loyalty_templates")
      .select(["id", "name"])
      .where("category_id", "=", to.id)
      .orderBy("sort_order")
      .execute(),
    effectiveCapabilities(tx, tenantId, from.id),
    effectiveCapabilities(tx, tenantId, to.id),
  ]);

  const fromIds = new Set(fromDefs.map((d) => d.id));
  const toIds = new Set(toDefs.map((d) => d.id));
  const counted = (definitionId: string) =>
    valueCounts.find((v) => v.definition_id === definitionId)?.n ?? 0;
  const impactOf = (definitionId: string): AttributeImpact => {
    const def = referenced.get(definitionId)!;
    return {
      definitionId,
      key: def.key,
      label: def.label,
      serviceCount: counted(definitionId),
    };
  };
  const hidden = valueCounts
    .filter((v) => fromIds.has(v.definition_id) && !toIds.has(v.definition_id))
    .map((v) => impactOf(v.definition_id));
  const restored = valueCounts
    .filter((v) => toIds.has(v.definition_id) && !fromIds.has(v.definition_id))
    .map((v) => impactOf(v.definition_id));

  // Services that would lack a value for each new definition (active services only; not enforced retroactively).
  const withValue = liveServices.length
    ? await tx
        .selectFrom("service_attribute_values")
        .select(["definition_id", sql<number>`count(*)::int`.as("n")])
        .where("tenant_id", "=", tenantId)
        .where(
          "service_id",
          "in",
          liveServices.map((s) => s.id),
        )
        .groupBy("definition_id")
        .execute()
    : [];
  const missing = toDefs
    .filter((d) => !fromIds.has(d.id))
    .map((d) => ({
      definitionId: d.id,
      key: d.key,
      label: d.label,
      required: d.isRequired,
      serviceCount:
        liveServices.length -
        (withValue.find((w) => w.definition_id === d.id)?.n ?? 0),
    }));
  const fromKeys = new Set(fromDefs.map((d) => d.key));
  const reEnter = toDefs
    .filter((d) => fromKeys.has(d.key) && !fromIds.has(d.id))
    .map((d) => d.key);

  const gained = toCaps.filter((c) => !fromCaps.includes(c));
  const lost = fromCaps.filter((c) => !toCaps.includes(c));
  const blocking: string[] = [];
  for (const c of lost) {
    const check = dataChecks.get(c);
    if (check && (await check(tx, tenantId))) blocking.push(c);
  }

  const basis = {
    from: from.code,
    to: to.code,
    services: services.n,
    hidden: hidden.map(({ definitionId, serviceCount }) => ({
      definitionId,
      serviceCount,
    })),
    restored: restored.map(({ definitionId, serviceCount }) => ({
      definitionId,
      serviceCount,
    })),
    missing: missing.map(({ definitionId, required, serviceCount }) => ({
      definitionId,
      required,
      serviceCount,
    })),
    capabilities: { gained, lost, blocking },
    loyaltyTemplates: loyaltyTemplates.map((l) => l.id),
  };
  return {
    from,
    tenant,
    basis,
    previewHash: canonicalHash(basis).toString("hex"),
    hidden,
    restored,
    missing,
    reEnter,
    serviceTemplates: serviceTemplates.n,
    loyaltyTemplates,
    capabilities: { gained, lost, blocking },
  };
}

function presentCategory(c: CategoryRow, locale: AppLocale) {
  return {
    code: c.code,
    name: pickLocalized(c.name, locale),
    iconKey: c.icon_key,
    unitLabel: {
      singular: pickLocalized(c.default_unit_label_singular, locale),
      plural: pickLocalized(c.default_unit_label_plural, locale),
    },
  };
}

async function programSummary(
  tx: Transaction<Database>,
  tenantId: string,
  locale: AppLocale,
) {
  const v = await tx
    .selectFrom("loyalty_programs as p")
    .innerJoin("loyalty_program_versions as v", (j) =>
      j
        .onRef("v.tenant_id", "=", "p.tenant_id")
        .onRef("v.id", "=", "p.current_version_id"),
    )
    .innerJoin("tenants as t", "t.id", "p.tenant_id")
    .select([
      "p.status",
      "v.version_no",
      "v.earning_model",
      "v.required_points",
      "v.unit_label_plural",
      "v.reward_type",
      "v.reward_name",
      "v.reward_discount_bp",
      "v.reward_amount_minor",
      "t.currency",
    ])
    .where("p.tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!v) return null;
  return {
    status: v.status,
    versionNo: v.version_no,
    earningModel: v.earning_model,
    requiredPoints: v.required_points,
    unitLabelPlural: v.unit_label_plural,
    rewardText: formatReward(
      {
        type: v.reward_type,
        name: v.reward_name,
        discountBp: v.reward_discount_bp,
        amountMinor:
          v.reward_amount_minor === null ? null : Number(v.reward_amount_minor),
      },
      locale,
      v.currency,
    ),
  };
}

/** GET /t/{slug}/category-change/preview?to= (read-only). */
export async function preview(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  toCode: string,
  locale: AppLocale,
) {
  return withTenantTx(
    db,
    { tenantId: t.tenantId, userId, actorType: "user" },
    (tx) => previewIn(tx, t.tenantId, toCode, locale, false),
  );
}

/** The preview inside a tenant transaction; shared by owners and the platform support path. */
export async function previewIn(
  tx: Tx,
  tenantId: string,
  toCode: string,
  locale: AppLocale,
  allowNonActive: boolean,
): Promise<Outcome<unknown>> {
  {
    const to = await targetCategory(tx, toCode, allowNonActive);
    if (!to) return rejected(404, "CATEGORY_NOT_FOUND");
    const current = await tx
      .selectFrom("tenants")
      .select("category_id")
      .where("id", "=", tenantId)
      .executeTakeFirstOrThrow();
    if (to.id === current.category_id)
      return rejected(409, "INVALID_TRANSITION", { reason: "same_category" });
    const i = await computeImpact(tx, tenantId, to);
    const label = (a: { label: Localized }) => pickLocalized(a.label, locale);
    return ok({
      from: presentCategory(i.from, locale),
      to: presentCategory(to, locale),
      services: { count: i.basis.services, unchanged: true },
      attributesHidden: i.hidden.map((a) => ({
        key: a.key,
        label: label(a),
        serviceCount: a.serviceCount,
      })),
      attributesRestored: i.restored.map((a) => ({
        key: a.key,
        label: label(a),
        serviceCount: a.serviceCount,
      })),
      attributesMissing: i.missing.map((a) => ({
        key: a.key,
        label: label(a),
        required: a.required,
        serviceCount: a.serviceCount,
      })),
      attributesReEnter: i.reEnter,
      // The program is never changed by a category change (§14.6): its current rules are shown as is.
      loyalty: {
        unchanged: true,
        summary: await programSummary(tx, tenantId, locale),
        newTemplates: i.loyaltyTemplates.map((l) => ({
          id: l.id,
          name: pickLocalized(l.name, locale),
        })),
      },
      serviceSuggestions: { count: i.serviceTemplates },
      capabilities: i.capabilities,
      cardPreview: {
        before: {
          businessName: i.tenant.name,
          branding: i.tenant.branding,
          category: presentCategory(i.from, locale),
        },
        after: {
          businessName: i.tenant.name,
          branding: i.tenant.branding,
          category: presentCategory(to, locale),
        },
      },
      previewHash: i.previewHash,
    });
  }
}

export interface ConfirmInput {
  categoryCode: string;
  previewHash: string;
  reason?: string | undefined;
}

/**
 * POST /t/{slug}/category (IK, re-auth): L1 FOR UPDATE, recompute, compare hashes, then change only
 * the category and record history + audit (§14.6 step 2). Enqueues `wallet.tenant_changed` (P11).
 */
export async function confirm(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  key: string,
  body: ConfirmInput,
  locale: AppLocale,
  meta: { ip: string | null; userAgent: string | null },
) {
  return withTenantTx(
    db,
    { tenantId: t.tenantId, userId, actorType: "user" },
    (tx) =>
      idempotent(
        tx,
        {
          tenantId: t.tenantId,
          key,
          membershipId: t.membershipId,
          endpoint: "POST /t/{slug}/category",
          request: body,
        },
        async (): Promise<Outcome<unknown>> => {
          const locked = await lockTenant(tx, t.tenantId, "operate", "update");
          if (isOutcome(locked)) return locked;
          return applyChange(
            tx,
            t.tenantId,
            body,
            locale,
            { type: "user", userId, membershipId: t.membershipId },
            meta,
            false,
          );
        },
      ),
  );
}

/**
 * Recompute, compare hashes, change only the category, record history + audit (§14.6 step 2).
 * The caller holds L1 FOR UPDATE. Platform support passes `allowNonActive` (hidden/retired targets).
 */
export async function applyChange(
  tx: Tx,
  tenantId: string,
  body: ConfirmInput,
  locale: AppLocale,
  actor: { type: "user" | "platform"; userId: string; membershipId?: string },
  meta: { ip: string | null; userAgent: string | null },
  allowNonActive: boolean,
): Promise<Outcome<unknown>> {
  const to = await targetCategory(tx, body.categoryCode, allowNonActive);
  if (!to) return rejected(404, "CATEGORY_NOT_FOUND");
  const current = await tx
    .selectFrom("tenants")
    .select("category_id")
    .where("id", "=", tenantId)
    .executeTakeFirstOrThrow();
  if (to.id === current.category_id)
    return rejected(409, "INVALID_TRANSITION", { reason: "same_category" });

  const i = await computeImpact(tx, tenantId, to);
  if (i.previewHash !== body.previewHash)
    return rejected(409, "CATEGORY_PREVIEW_STALE");
  if (i.capabilities.blocking.length)
    return rejected(409, "CATEGORY_CHANGE_BLOCKED", {
      capability: i.capabilities.blocking[0],
    });

  await tx
    .updateTable("tenants")
    .set({ category_id: to.id })
    .where("id", "=", tenantId)
    .execute();
  const historyId = uuidv7();
  await tx
    .insertInto("tenant_category_history")
    .values({
      id: historyId,
      tenant_id: tenantId,
      from_category_id: i.from.id,
      to_category_id: to.id,
      changed_by_user_id: actor.userId,
      actor_type: actor.type,
      reason: body.reason ?? null,
      impact: i.basis,
      preview_hash: Buffer.from(i.previewHash, "hex"),
    })
    .execute();
  await recordAudit(tx, {
    tenantId: tenantId,
    actorType: actor.type,
    actorUserId: actor.userId,
    actorMembershipId: actor.membershipId ?? null,
    action: "tenant.category_changed",
    targetType: "tenant",
    targetId: tenantId,
    ...(body.reason ? { reason: body.reason } : {}),
    metadata: { from: i.from.code, to: to.code, historyId },
    ...meta,
  });
  await walletTenantChanged(tx, tenantId); // §14.6: the category icon changes on passes
  return ok({ category: presentCategory(to, locale), historyId });
}

/** GET /t/{slug}/category-change/history (B-17 "change history"). */
export async function history(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  locale: AppLocale,
) {
  return withTenantTx(
    db,
    { tenantId: t.tenantId, userId, actorType: "user" },
    async (tx) => {
      const rows = await tx
        .selectFrom("tenant_category_history as h")
        .innerJoin("business_categories as f", "f.id", "h.from_category_id")
        .innerJoin("business_categories as c", "c.id", "h.to_category_id")
        .leftJoin("users as u", "u.id", "h.changed_by_user_id")
        .select([
          "h.id",
          "h.created_at",
          "h.reason",
          "h.actor_type",
          "f.name as from_name",
          "c.name as to_name",
          "u.full_name",
        ])
        .where("h.tenant_id", "=", t.tenantId)
        .orderBy("h.created_at", "desc")
        .execute();
      return ok({
        items: rows.map((r) => ({
          id: r.id,
          at: r.created_at,
          from: pickLocalized(r.from_name, locale),
          to: pickLocalized(r.to_name, locale),
          reason: r.reason,
          actorType: r.actor_type,
          changedBy: r.full_name,
        })),
      });
    },
  );
}
