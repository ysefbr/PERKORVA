import { Spinner } from '@lp/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BusinessHeader, Page } from '../components.js';
import { CardApiError, fetchJoin, postJoin, resolveApiUrl, type JoinInfo } from '../lib/api.js';
import { Link, navigate } from '../router.js';

/**
 * C-08 Self-registration (`/j/:slug`). Turnstile loads only on this page (§4.4 CSP note); the
 * development site key is Cloudflare's always-pass test key. 201 opens the new card with home-screen
 * guidance; 202 is a neutral message that never says whether the phone was already known.
 */
const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '1x00000000000000000000AA';
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render(el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void; language?: string }): string;
  reset(id: string): void;
}

function useTurnstile(el: React.RefObject<HTMLDivElement | null>, language: string) {
  const [token, setToken] = useState<string | null>(null);
  const widget = useRef<string | null>(null);
  useEffect(() => {
    const w = window as unknown as { turnstile?: TurnstileApi };
    const render = () => {
      if (!el.current || !w.turnstile || widget.current) return;
      widget.current = w.turnstile.render(el.current, { sitekey: SITE_KEY, callback: setToken, 'expired-callback': () => setToken(null), language });
    };
    if (w.turnstile) render();
    else if (!document.querySelector(`script[src="${SCRIPT}"]`)) {
      const s = document.createElement('script');
      s.src = SCRIPT;
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    } else {
      document.querySelector(`script[src="${SCRIPT}"]`)!.addEventListener('load', render);
    }
  }, [el, language]);
  const reset = () => {
    const w = window as unknown as { turnstile?: TurnstileApi };
    if (widget.current && w.turnstile) w.turnstile.reset(widget.current);
    setToken(null);
  };
  return { token, reset };
}

export function Join({ slug }: { slug: string }) {
  const { t, i18n } = useTranslation();
  const [info, setInfo] = useState<JoinInfo | 'closed' | 'error' | null>(null);
  const [firstName, setFirstName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'neutral' | 'captcha' | 'invalid' | 'limited' | 'error'>('idle');
  const box = useRef<HTMLDivElement>(null);
  const turnstile = useTurnstile(box, i18n.language);

  useEffect(() => {
    fetchJoin(slug, i18n.language).then(setInfo, (e: unknown) => setInfo(e instanceof CardApiError && e.status === 404 ? 'closed' : 'error'));
  }, [slug, i18n.language]);

  if (info === null) {
    return (
      <Page>
        <Spinner label={t('common.loading')} />
      </Page>
    );
  }
  if (info === 'closed' || info === 'error') {
    return (
      <Page>
        <p role="alert">{info === 'closed' ? t('join.closed') : t('errors.NETWORK_ERROR')}</p>
      </Page>
    );
  }

  const submit = async () => {
    if (!turnstile.token) return;
    setState('sending');
    try {
      const r = await postJoin(slug, { firstName: firstName.trim(), phone: phone.trim(), consent: { granted: consent, channels: consent ? info.consentChannels : [] }, turnstileToken: turnstile.token, locale: i18n.language });
      if (r.cardLinkUrl) {
        const path = new URL(r.cardLinkUrl).pathname;
        navigate(`${path}?welcome=1`, true);
        return;
      }
      setState('neutral');
    } catch (e) {
      turnstile.reset();
      if (e instanceof CardApiError && e.status === 400) setState(e.paths.includes('turnstileToken') ? 'captcha' : 'invalid');
      else if (e instanceof CardApiError && e.status === 429) setState('limited');
      else if (e instanceof CardApiError && e.status === 404) setInfo('closed');
      else setState('error');
    }
  };

  if (state === 'neutral') {
    return (
      <Page>
        <BusinessHeader name={info.business.name} iconKey={info.business.iconKey} colors={info.business.colors} categoryName={info.business.categoryName} logoUrl={resolveApiUrl(info.business.logoUrl)} />
        <p role="status">{t('join.neutral', { business: info.business.name })}</p>
        <Link to="/help/lost-card" className="underline">
          {t('lost.title')}
        </Link>
      </Page>
    );
  }

  return (
    <Page>
      <BusinessHeader name={info.business.name} iconKey={info.business.iconKey} colors={info.business.colors} categoryName={info.business.categoryName} logoUrl={resolveApiUrl(info.business.logoUrl)} />
      <h2 className="text-lg font-semibold">{t('join.title')}</h2>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t('join.firstName')}</span>
          <input className="min-h-12 rounded-xl border border-charcoal/15 bg-white px-3 text-base text-charcoal dark:border-white/12 dark:bg-[#14161b] dark:text-[#f4f4f5]" autoComplete="given-name" maxLength={60} required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t('join.phone')}</span>
          <input className="min-h-12 rounded-xl border border-charcoal/15 bg-white px-3 text-base text-charcoal dark:border-white/12 dark:bg-[#14161b] dark:text-[#f4f4f5]" type="tel" dir="ltr" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" className="size-5 shrink-0 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span className="text-sm leading-snug">{t('join.consent', { business: info.business.name })}</span>
        </label>
        <div ref={box} />
        {state === 'captcha' ? <p role="alert" className="text-danger-600">{t('join.captcha')}</p> : null}
        {state === 'invalid' ? <p role="alert" className="text-danger-600">{t('join.invalid')}</p> : null}
        {state === 'limited' ? <p role="alert" className="text-danger-600">{t('errors.RATE_LIMITED')}</p> : null}
        {state === 'error' ? <p role="alert" className="text-danger-600">{t('errors.GENERIC')}</p> : null}
        <button type="submit" className="min-h-12 rounded-xl bg-brand-600 px-4 text-base font-medium text-white transition hover:bg-brand-700 disabled:opacity-50" disabled={!turnstile.token || state === 'sending' || !firstName.trim() || !phone.trim()}>
          {t('join.submit')}
        </button>
      </form>
    </Page>
  );
}

/** C-09 Lost card (`/help/lost-card`), v1 wording; OTP recovery is v2 (DEC-09). */
export function LostCard() {
  const { t } = useTranslation();
  return (
    <Page back="/">
      <h1 className="text-xl font-semibold">{t('lost.title')}</h1>
      <p>{t('lost.body')}</p>
    </Page>
  );
}
