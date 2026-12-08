export type StatusTone = 'success' | 'brand' | 'warning' | 'danger' | 'neutral';

/** Badge colour for a business, subscription, invoice or payment status. */
export const statusTone = (s: string): StatusTone => (['active', 'paid', 'succeeded', 'verified'].includes(s) ? 'success' : ['trial', 'trialing', 'issued', 'pending', 'incomplete'].includes(s) ? 'brand' : ['past_due', 'needs_review', 'partially_refunded', 'unmatched'].includes(s) ? 'warning' : ['suspended', 'failed', 'void', 'rejected', 'uncollectible', 'cancelled'].includes(s) ? 'danger' : 'neutral');
