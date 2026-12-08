/**
 * A-13 configuration: keys grouped by their first part (billing, lifecycle, trial…), filtered by a
 * search over the key and its description. Empty groups are left out.
 */
export function groupConfig<T extends { key: string }>(items: T[], query: string, describe: (key: string) => string): { group: string; items: T[] }[] {
  const q = query.trim().toLowerCase();
  const hit = (i: T) => !q || i.key.toLowerCase().includes(q) || describe(i.key).toLowerCase().includes(q);
  const groups = new Map<string, T[]>();
  for (const i of [...items].sort((a, b) => a.key.localeCompare(b.key))) {
    if (!hit(i)) continue;
    const g = i.key.split('.')[0]!;
    groups.set(g, [...(groups.get(g) ?? []), i]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([group, list]) => ({ group, items: list }));
}
