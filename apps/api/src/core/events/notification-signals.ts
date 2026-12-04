import type { Transaction } from 'kysely';
import type { Database } from '../db/schema.js';
import { signalQueue } from './wallet-signals.js';

/**
 * Notification signals (plan §11.7 T1 "for each reward: enqueue notify.reward_unlocked", §16).
 * Called by loyalty inside its transaction for rewards issued by a visit or an adjustment (not by a
 * recalculation, which only re-issues what the customer already had). Consent, entitlement and quiet
 * hours are decided later by the notifications pipeline; here we only skip tenants that turned the
 * message off entirely.
 */
export async function notifyRewardsIssued(tx: Transaction<Database>, tenantId: string, rewardIds: readonly string[]): Promise<void> {
  const queue = signalQueue();
  if (!queue || !rewardIds.length) return;
  const t = await tx.selectFrom('tenants').select('settings').where('id', '=', tenantId).executeTakeFirst();
  const toggles = (t?.settings as { notifications?: { rewardUnlocked?: Record<string, boolean> } } | undefined)?.notifications?.rewardUnlocked ?? {};
  if (!Object.values(toggles).some(Boolean)) return;
  for (const rewardId of rewardIds) await queue.enqueue(tx, 'notify.reward_unlocked', { tenantId, rewardId }, { singletonKey: rewardId });
}
