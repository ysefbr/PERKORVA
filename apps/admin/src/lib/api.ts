import type { TFunction } from 'i18next';

/**
 * admin-api client (plan §20): `credentials: 'include'` + CSRF header, admin-api host only.
 * Development proxies /api to admin-api (vite.config.ts), so requests are same-origin.
 */
const BASE = (import.meta.env.VITE_ADMIN_API_URL as string | undefined) ?? '';
export const PLATFORM_BASE = `${BASE}/api/v1/platform`;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly body: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

let csrf: string | null = null;
export const setCsrf = (t: string | null | undefined) => {
  csrf = t ?? null;
};

export async function api<T>(path: string, init: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT'; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json', ...init.headers };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_BASE}${path}`, { method, headers, credentials: 'include', ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', {});
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, typeof body.code === 'string' ? body.code : 'INTERNAL_ERROR', body);
  return body as T;
}

export const isApiError = (e: unknown, code: string) => e instanceof ApiError && e.code === code;

export function errorText(t: TFunction, e: unknown): string {
  if (!(e instanceof ApiError)) return t('errors.generic');
  const msg = t(`errors.${e.code}`, { defaultValue: t('errors.generic'), ...e.body });
  return e.body.requestId ? `${msg} (${String(e.body.requestId)})` : msg;
}

export const cursorQuery = (params: Record<string, string | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};
