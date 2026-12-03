/**
 * API client (plan §20): cookies with `credentials: 'include'`, the CSRF token on every non-GET,
 * problem+json → ApiError. In development Vite proxies /api to the API, so requests are same-origin.
 */
export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const BASE = API_BASE;

export interface ProblemError {
  path: string;
  code: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly body: Record<string, unknown> & { errors?: ProblemError[]; requestId?: string },
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

let csrfToken: string | null = null;
export const setCsrfToken = (token: string | null | undefined) => {
  csrfToken = token ?? null;
};

export async function api<T>(path: string, init: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; headers?: Record<string, string>; retried?: boolean } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json', ...init.headers };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/v1${path}`, {
      method,
      headers,
      credentials: 'include',
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', {});
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // §10.4: lock retries exhausted on the server. Retry once after Retry-After with the SAME request
    // (and the same Idempotency-Key), so a replay can never create twice.
    if (res.status === 503 && data.code === 'TRANSIENT_CONFLICT' && !init.retried) {
      await new Promise((r) => setTimeout(r, 1000 * Number(res.headers.get('Retry-After') ?? 1)));
      return api<T>(path, { ...init, retried: true });
    }
    throw new ApiError(res.status, typeof data.code === 'string' ? data.code : 'INTERNAL_ERROR', data);
  }
  return data as T;
}

export const isApiError = (e: unknown, code?: string): e is ApiError => e instanceof ApiError && (code === undefined || e.code === code);

/**
 * Idempotency key for one logical submission (plan §10.5): keep it across retries of the same
 * request and make a new one after success, so a double tap or a lost response never duplicates.
 */
export const newIdempotencyKey = () => crypto.randomUUID();
