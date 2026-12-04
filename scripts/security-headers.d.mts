export type App = 'web' | 'card' | 'admin' | 'site';
export interface Origins {
  api: string;
  assets?: string;
  sentry?: string;
  /** Site only: the apex host (www → apex) and noindex for staging. */
  host?: string;
  noindex?: boolean;
}
export interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}
export const SITE_THEME_SCRIPT: string;
export function headersFor(app: App, origins: Origins): HeaderRule[];
export function headersForPath(app: App, origins: Origins, path: string): Record<string, string>;
export function vercelConfig(app: App, origins: Origins): { headers: HeaderRule[]; rewrites?: { source: string; destination: string }[]; redirects?: object[] };
