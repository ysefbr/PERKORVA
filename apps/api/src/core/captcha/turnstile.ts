/**
 * Cloudflare Turnstile (plan §2 stack: public self sign-up). The server verifies the widget token
 * with siteverify BEFORE any database transaction (§10.1 rule 2: no network calls inside one).
 * Development and tests use Cloudflare's documented test secret, which always passes; staging and
 * production must configure a real secret (EXT-11).
 */
export interface CaptchaVerifier {
  verify(token: string, ip: string | null): Promise<boolean>;
}

/** Cloudflare's published "always passes" test secret (development only). */
export const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function turnstileVerifier(secret: string, fetchImpl: typeof fetch = fetch): CaptchaVerifier {
  return {
    async verify(token, ip) {
      const body = new URLSearchParams({ secret, response: token });
      if (ip) body.set('remoteip', ip);
      try {
        const res = await fetchImpl(SITEVERIFY, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
        const data = (await res.json()) as { success?: unknown };
        return data.success === true;
      } catch {
        return false; // fail closed: an unreachable verifier never lets a sign-up through
      }
    },
  };
}
