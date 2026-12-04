/** Build-time snapshot of GET /plans and GET /categories (plan §P15.2 "Data"); the JSON is not committed. */
export interface Money {
  amountMinor: number;
  currency: string;
}
export interface Plan {
  code: string;
  name: string;
  description: string | null;
  trialDays: number;
  prices: { month: Money | null; year: Money | null };
  entitlements: Record<string, unknown>;
}
export interface Category {
  code: string;
  name: string;
  description: string | null;
  iconKey: string;
}
export interface Snapshot {
  source: 'api' | 'fixture';
  takenAt: string;
  plans: Plan[];
  categories: Record<'fr' | 'ar' | 'en', Category[]>;
}
