/** Small display rules for the home page (B-03), kept pure so they can be tested. */

export interface AxisLabel {
  index: number;
  anchor: 'start' | 'middle' | 'end';
}

/**
 * Which days of the visits chart get a date under them: every `every`th day plus the last one.
 * A weekly label closer than `minGap` days to the last one is dropped (they would overlap), and
 * the first and last labels are anchored to their edge so the chart never clips them.
 */
export function axisLabels(n: number, every = 7, minGap = 4): AxisLabel[] {
  if (n <= 0) return [];
  const last = n - 1;
  const out: AxisLabel[] = [];
  for (let i = 0; i < last; i += every) {
    if (i === 0 || last - i >= minGap) out.push({ index: i, anchor: i === 0 ? 'start' : 'middle' });
  }
  out.push({ index: last, anchor: last === 0 ? 'start' : 'end' });
  return out;
}

/** The owner's loyalty unit for a count: singular for exactly one when there is one. */
export function unitLabel(count: number, singular: string | null, plural: string | null, fallback = ''): string {
  if (count === 1 && singular) return singular;
  return plural ?? singular ?? fallback;
}

/** "Register your first customer" only while there are none; afterwards just "Add a customer". */
export function customerCtaKey(customers: number | undefined): 'home.nextCustomer' | 'home.addCustomer' {
  return customers === 0 ? 'home.nextCustomer' : 'home.addCustomer';
}
