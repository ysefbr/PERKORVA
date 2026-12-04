export type App = 'web' | 'card' | 'admin';
export interface Origins {
  api: string;
  assets?: string;
  sentry?: string;
}
export interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}
export function headersFor(app: App, origins: Origins): HeaderRule[];
export function headersForPath(app: App, origins: Origins, path: string): Record<string, string>;
export function vercelConfig(app: App, origins: Origins): { headers: HeaderRule[]; rewrites: { source: string; destination: string }[] };
