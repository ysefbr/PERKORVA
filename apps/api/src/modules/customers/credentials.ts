import type { Transaction } from 'kysely';
import type { Database } from '../../core/db/schema.js';
import { deriveQrToken, hashToken, newCardLinkToken, tokenHint, type CredentialKind, type TokenKeys } from '../../core/crypto/tokens.js';
import { uuidv7 } from '../../core/ids.js';

/** Credential lifecycle (plan §12.3). Callers hold the customer lock (L2); this takes L6. */
type Tx = Transaction<Database>;
export type RevokeReason = 'rotated' | 'customer_deactivated' | 'customer_anonymized' | 'key_rotation' | 'tenant_archived';

export interface CredentialDeps {
  tokens: TokenKeys;
  cardAppUrl: string;
}

/** `last_used_at` is refreshed at most once per hour per credential (no write on every card load or scan). */
export const LAST_USED_GRANULARITY_MS = 3_600_000;

export const cardLinkUrl = (deps: CredentialDeps, token: string) => `${deps.cardAppUrl.replace(/\/$/, '')}/c/${token}`;

/** Inserts active credentials; returns the card-link token, which exists only in this response. */
export async function issueCredentials(
  tx: Tx,
  deps: CredentialDeps,
  tenantId: string,
  customerId: string,
  membershipId: string | null,
  kinds: readonly CredentialKind[],
): Promise<{ cardLinkToken?: string }> {
  const out: { cardLinkToken?: string } = {};
  for (const kind of kinds) {
    const id = uuidv7();
    const token = kind === 'card_link' ? newCardLinkToken() : deriveQrToken(deps.tokens, id);
    await tx
      .insertInto('customer_credentials')
      .values({
        id,
        tenant_id: tenantId,
        customer_id: customerId,
        kind,
        token_hash: hashToken(deps.tokens, kind, token),
        hash_key_version: deps.tokens.pepperVersion,
        derivation_key_version: kind === 'qr' ? deps.tokens.qrVersion : null,
        token_hint: tokenHint(token),
        created_by_membership_id: membershipId,
      })
      .execute();
    if (kind === 'card_link') out.cardLinkToken = token;
  }
  return out;
}

/** L6: lock the customer's active credentials (ascending id), then revoke the requested kinds. */
export async function revokeCredentials(
  tx: Tx,
  tenantId: string,
  customerId: string,
  kinds: readonly CredentialKind[],
  reason: RevokeReason,
  membershipId: string | null,
  now: Date,
): Promise<void> {
  const rows = await tx
    .selectFrom('customer_credentials')
    .select(['id', 'kind'])
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('status', '=', 'active')
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const ids = rows.filter((r) => kinds.includes(r.kind as CredentialKind)).map((r) => r.id);
  if (!ids.length) return;
  await tx
    .updateTable('customer_credentials')
    .set({ status: 'revoked', revoked_at: now, revoked_reason: reason, revoked_by_membership_id: membershipId })
    .where('tenant_id', '=', tenantId)
    .where('id', 'in', ids)
    .execute();
}

export async function credentialStatus(tx: Tx, tenantId: string, customerId: string) {
  const rows = await tx
    .selectFrom('customer_credentials')
    .select(['kind', 'created_at', 'last_used_at'])
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('status', '=', 'active')
    .execute();
  const of = (kind: CredentialKind) => {
    const r = rows.find((x) => x.kind === kind);
    return r ? { activeSince: r.created_at, lastUsedAt: r.last_used_at } : null;
  };
  return { qr: of('qr'), cardLink: of('card_link') };
}

/** The QR value is re-derivable (wallet passes, card page); the card link never is (§12.1). */
export async function activeQrValue(tx: Tx, deps: CredentialDeps, tenantId: string, customerId: string): Promise<string | null> {
  const r = await tx
    .selectFrom('customer_credentials')
    .select(['id', 'derivation_key_version'])
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('kind', '=', 'qr')
    .where('status', '=', 'active')
    .executeTakeFirst();
  return r ? deriveQrToken(deps.tokens, r.id, r.derivation_key_version ?? deps.tokens.qrVersion) : null;
}
