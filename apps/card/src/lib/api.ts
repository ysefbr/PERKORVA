/**
 * Card API client (plan §19.9). The card-link token is the only credential: it goes in the
 * Authorization header, never in a query string, and requests never carry cookies.
 */
const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

export function resolveApiUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith('/') ? `${API}${url}` : url;
}

export interface Colors {
  themeId?: string;
  primaryColor?: string;
  foregroundColor?: string;
  labelColor?: string;
}

export interface OpeningHours {
  [day: string]: { open: string; close: string }[];
}

export interface CardData {
  business: {
    name: string;
    logoUrl: string | null;
    colors: Colors | null;
    categoryName: string | null;
    address: { line1?: string; city?: string } | null;
    phone: string | null;
    locations: { name: string; address: { line1?: string; city?: string } | null; latitude: number | null; longitude: number | null; openingHours: OpeningHours | null }[];
  };
  customer: { firstName: string; memberCode: string };
  category: { iconKey: string };
  program: {
    status: 'active' | 'paused' | 'not_configured' | 'ended';
    earningModel: 'per_visit' | 'per_service' | 'per_amount' | null;
    rules: {
      requiredPoints: number;
      unitLabelSingular: string;
      unitLabelPlural: string;
      rewardText: string;
      pointsPerVisit: number | null;
      amountUnitMinor: number | null;
      pointsPerAmountUnit: number | null;
      rewardValidityDays: number | null;
      currency: string;
    } | null;
  };
  qrValue: string | null;
  progress: { earnedPoints: number; requiredPoints: number; remaining: number; unitLabelSingular: string; unitLabelPlural: string } | null;
  nextRewardText: string | null;
  rewards: { available: { id: string; type: string; text: string; expiresAt: string | null }[]; recent: { id: string; text: string; status: string; at: string | null }[] };
  consent: { granted: boolean; channels: string[]; at: string | null; availableChannels: string[] };
  wallet: { apple: boolean; google: boolean };
  fetchedAt: string;
}

export interface HistoryItem {
  date: string;
  kind: 'visit' | 'adjustment';
  branchName: string | null;
  services: string[];
  points: number;
  amountMinor: number | null;
  currency: string | null;
}

export interface RewardItem {
  id: string;
  text: string;
  status: 'available' | 'redeemed' | 'expired' | 'cancelled';
  issuedAt: string;
  expiresAt: string | null;
  redeemedAt: string | null;
}

export class CardApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    /** Field paths of a 400 VALIDATION_FAILED (e.g. "phone", "turnstileToken"). */
    public readonly paths: string[] = [],
  ) {
    super(code);
  }
}

/** Card answers that mean "this link is gone": the device copy must be purged (§23.3). */
export const isGone = (e: unknown) => e instanceof CardApiError && (e.status === 404 || e.status === 410);

async function call<T>(path: string, init: { token?: string; method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 10_000);
  try {
    const res = await fetch(`${API}/api/v1${path}`, {
      method: init.method ?? 'GET',
      credentials: 'omit',
      cache: 'no-store',
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        ...(init.token ? { Authorization: `Card ${init.token}` } : {}),
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (res.status === 204) return undefined as T;
    const body = (await res.json().catch(() => ({}))) as { code?: string; errors?: { path?: string }[] };
    if (!res.ok) throw new CardApiError(res.status, body.code ?? 'GENERIC', (body.errors ?? []).map((x) => x.path ?? ''));
    return body as T;
  } catch (e) {
    if (e instanceof CardApiError) throw e;
    throw new CardApiError(0, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

/** Network-first with a 4-second timeout (§23.3); the caller falls back to the device cache. */
export const fetchCard = (token: string, locale: string) => call<CardData>(`/public/card?locale=${locale}`, { token, timeoutMs: 4000 });
export const fetchHistory = (token: string, cursor: string | null) => call<{ items: HistoryItem[]; nextCursor: string | null }>(`/public/card/visits${cursor ? `?cursor=${cursor}` : ''}`, { token });
export const fetchRewards = (token: string, locale: string, cursor: string | null) =>
  call<{ items: RewardItem[]; nextCursor: string | null }>(`/public/card/rewards?locale=${locale}${cursor ? `&cursor=${cursor}` : ''}`, { token });
/** C-06 (§4.4): Apple needs a 60-second download ticket (Safari navigates to it); Google a save link. */
export const walletAppleTicket = (token: string) => call<{ downloadUrl: string }>('/public/card/wallet/apple/ticket', { token, method: 'POST', body: {} });
export const walletGoogle = (token: string) => call<{ saveUrl: string }>('/public/card/wallet/google', { token, method: 'POST', body: {} });
export const putConsent = (token: string, granted: boolean, channels: string[]) => call<void>('/public/card/consent', { token, method: 'PUT', body: { granted, channels } });

export interface JoinInfo {
  business: { name: string; logoUrl: string | null; colors: Colors | null; categoryName: string | null; iconKey: string };
  consentChannels: string[];
}
export const fetchJoin = (slug: string, locale: string) => call<JoinInfo>(`/public/join/${encodeURIComponent(slug)}?locale=${locale}`);
export const postJoin = (slug: string, body: { firstName: string; phone: string; consent: { granted: boolean; channels: string[] }; turnstileToken: string; locale: string }) =>
  call<{ cardLinkUrl?: string; message?: string }>(`/public/join/${encodeURIComponent(slug)}`, { method: 'POST', body });
