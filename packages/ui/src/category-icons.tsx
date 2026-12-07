import { Car, Coffee, Dumbbell, Flower2, Hand, HeartHandshake, Scissors, Sparkles, Store, type LucideIcon } from 'lucide-react';

/**
 * Category icon keys (data: business_categories.icon_key) → one neutral line-icon set (plan §20 rule 5).
 * Keys are icon names, not category codes; an unknown key falls back to a generic storefront.
 */
const ICONS: Record<string, LucideIcon> = {
  scissors: Scissors,
  sparkles: Sparkles,
  hand: Hand,
  flower: Flower2,
  'heart-handshake': HeartHandshake,
  car: Car,
  dumbbell: Dumbbell,
  coffee: Coffee,
  store: Store,
};

/** Keys offered by the category editor's icon picker (A-15). */
export const CATEGORY_ICON_KEYS = Object.keys(ICONS);

export function CategoryIcon({ iconKey, className = 'size-6' }: { iconKey: string; className?: string }) {
  const Icon = ICONS[iconKey] ?? Store;
  return <Icon aria-hidden="true" className={className} strokeWidth={1.75} />;
}
