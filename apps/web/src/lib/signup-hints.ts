/**
 * Sign-up hints from the public website (plan §P15.3): `/register?plan=…&category=…&lang=…`. They are
 * HINTS only: kept on this device for 7 days (the email link may be opened later), the category step and
 * the plan step use them when they name an active category or plan, and ignore them otherwise.
 */
const KEY = 'lp.signupHints';
const TTL = 7 * 86_400_000;
const CODE = /^[a-z][a-z0-9_]{1,39}$/;

interface Hints {
  plan?: string;
  category?: string;
  at: number;
}

function read(): Hints | null {
  try {
    const h = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Hints | null;
    return h && Date.now() - h.at < TTL ? h : null;
  } catch {
    return null;
  }
}

/** Stores valid hints from the query string; returns the language hint (fr/ar/en) if any. */
export function captureSignupHints(params: URLSearchParams): 'fr' | 'ar' | 'en' | null {
  const plan = params.get('plan');
  const category = params.get('category');
  const lang = params.get('lang');
  if ((plan && CODE.test(plan)) || (category && CODE.test(category))) {
    // A plan from the pricing page and a category from a business page both count (merged).
    const prev = read();
    const next: Hints = { ...(prev?.plan ? { plan: prev.plan } : {}), ...(prev?.category ? { category: prev.category } : {}), at: Date.now() };
    if (plan && CODE.test(plan)) next.plan = plan;
    if (category && CODE.test(category)) next.category = category;
    localStorage.setItem(KEY, JSON.stringify(next));
  }
  return lang === 'fr' || lang === 'ar' || lang === 'en' ? lang : null;
}

export const signupHint = (kind: 'plan' | 'category'): string | null => read()?.[kind] ?? null;

export function clearSignupHint(kind: 'plan' | 'category'): void {
  const h = read();
  if (!h) return;
  delete h[kind];
  if (h.plan || h.category) localStorage.setItem(KEY, JSON.stringify(h));
  else localStorage.removeItem(KEY);
}
