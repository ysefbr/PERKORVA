import { ProgressDisplay, Spinner } from '@lp/ui';
import { QRCode } from '@lp/ui/qr';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useCard } from '../card-state.js';
import { BusinessHeader, CardError, Freshness, Page } from '../components.js';
import { CardApiError, walletAppleTicket, walletGoogle } from '../lib/api.js';
import { installPrompt, walletPlatform } from '../lib/device.js';
import { progressLabel, remainingText } from '../lib/text.js';
import { Link, navigate } from '../router.js';

/** C-02: the QR as large as possible on white, member code below, brightness hint. */
function QrFullScreen({ value, memberCode, onClose }: { value: string; memberCode: string; onClose: () => void }) {
  const { t } = useTranslation();
  const c = useCard();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={t('card.qrLabel')} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-white p-4 text-black" onClick={onClose}>
      <QRCode value={value} label={t('card.qrLabel')} className="w-[min(90vw,70vh)]" />
      <p className="font-mono text-2xl tracking-widest">{memberCode}</p>
      <p className="text-sm text-neutral-600">{t('card.brightness')}</p>
      {c.freshness && c.freshness !== 'fresh' ? <p className="rounded bg-warning-600/20 px-2 py-1 text-sm">{t('card.offlineShort')}</p> : null}
      <button type="button" className="min-h-12 px-4 underline" onClick={onClose}>
        {t('common.close')}
      </button>
    </div>
  );
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const DISMISS_KEY = 'lp.install.dismissed';

/** C-11: after the second visit to a card, offer installation (Android button or iOS steps). */
function InstallPrompt({ opens, welcome }: { opens: number; welcome: boolean }) {
  const { t } = useTranslation();
  const deferred = useSyncExternalStore(installPrompt.subscribe, installPrompt.get);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');
  if ((opens < 2 && !welcome) || dismissed || isStandalone() || (!deferred && !isIos())) return null;
  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-700">
      <p className="font-medium">{t('install.title')}</p>
      {deferred ? (
        <button type="button" className="min-h-12 rounded-lg bg-brand-600 px-4 font-medium text-white" onClick={() => void installPrompt.use()}>
          {t('install.android')}
        </button>
      ) : (
        <p className="text-sm">{t('install.ios')}</p>
      )}
      <button type="button" className="min-h-12 self-start px-2 text-sm underline" onClick={dismiss}>
        {t('install.later')}
      </button>
    </section>
  );
}

/**
 * C-06 wallet buttons (§18.1, §23): shown only when the API says the channel is available (platform
 * flag, plan, provider health) AND the device matches; online only (tickets are never cached).
 * Apple: ticket, then navigation to the `.pkpass`; Google: the save link. On failure the card itself
 * keeps working.
 */
function WalletButtons({ token, available, online }: { token: string; available: { apple: boolean; google: boolean }; online: boolean }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'apple' | 'google' | null>(null);
  const [failed, setFailed] = useState(false);
  const platform = walletPlatform();
  const show = { apple: available.apple && platform === 'ios', google: available.google && platform === 'android' };
  if (!online || (!show.apple && !show.google)) return null;
  const add = async (which: 'apple' | 'google') => {
    setBusy(which);
    setFailed(false);
    try {
      window.location.href = which === 'apple' ? (await walletAppleTicket(token)).downloadUrl : (await walletGoogle(token)).saveUrl;
    } catch (e) {
      setFailed(e instanceof CardApiError);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="flex flex-col items-center gap-2" aria-label={t('wallet.title')}>
      {(['apple', 'google'] as const)
        .filter((w) => show[w])
        .map((w) => (
          <button
            key={w}
            type="button"
            disabled={busy !== null}
            onClick={() => void add(w)}
            className="flex min-h-12 w-full max-w-[280px] items-center justify-center gap-2 rounded-xl bg-black px-4 font-semibold text-white disabled:opacity-60"
          >
            {busy === w ? t('wallet.opening') : t(`wallet.${w}`)}
          </button>
        ))}
      {failed ? (
        <p role="status" className="text-center text-sm text-neutral-600 dark:text-neutral-300">
          {t('wallet.unavailable')}
        </p>
      ) : null}
    </section>
  );
}

/** C-01 Loyalty card (`/c/:token`). */
export function CardHome() {
  const { t, i18n } = useTranslation();
  const c = useCard();
  const [full, setFull] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  if (c.error && !c.data) {
    return (
      <Page>
        <CardError code={c.error} />
      </Page>
    );
  }
  if (!c.data) {
    return (
      <Page>
        <Spinner label={t('common.loading')} />
      </Page>
    );
  }
  const card = c.data;
  const ended = card.program.status === 'ended';
  const qr = c.freshness === 'qr_hidden' || ended ? null : card.qrValue;
  const remaining = remainingText(t, i18n.language, card);
  const base = `/c/${c.token}`;
  return (
    <Page>
      <BusinessHeader name={card.business.name} iconKey={card.category.iconKey} colors={card.business.colors} logoUrl={card.business.logoUrl} />
      <Freshness />
      <section className="flex flex-col gap-4 rounded-2xl border border-charcoal/10 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-charcoal-soft">
        <p className="text-lg font-medium">{t('card.hello', { name: card.customer.firstName })}</p>
        {ended ? <p className="rounded-xl bg-neutral-100 p-3 dark:bg-neutral-800">{t('errors.PROGRAM_ENDED')}</p> : null}
        {qr ? (
          <button
            type="button"
            aria-label={t('card.qrOpen')}
            className="mx-auto w-full max-w-[260px] cursor-pointer rounded-2xl bg-white p-4 ring-1 ring-charcoal/10 transition hover:ring-brand-600"
            onClick={() => setFull(true)}
          >
            <QRCode value={qr} label={t('card.qrLabel')} className="w-full" />
          </button>
        ) : null}
        <p className="text-center text-sm text-neutral-600 dark:text-neutral-300">
          {t('card.memberCode')}{' '}
          <span className="font-mono text-base font-bold tracking-widest text-charcoal dark:text-accent-cyan">{card.customer.memberCode}</span>
        </p>
        {card.progress && !ended ? (
          <section className="flex flex-col gap-2 border-t border-charcoal/10 pt-4 dark:border-white/10">
            <ProgressDisplay earned={card.progress.earnedPoints} required={card.progress.requiredPoints} label={progressLabel(t, card.progress)} />
            {remaining ? <p className="text-sm font-medium text-brand-700 dark:text-accent-cyan">{remaining}</p> : null}
          </section>
        ) : null}
      </section>
      {card.program.status === 'paused' ? <p className="rounded-xl bg-neutral-100 p-3 text-sm dark:bg-neutral-800">{t('card.paused')}</p> : null}
      {card.rewards.available.length ? (
        <Link to={`${base}/rewards`} className="rounded-2xl border border-brand-600/30 bg-brand-50 p-4 font-medium text-brand-700 dark:border-accent-cyan/40 dark:bg-accent-cyan/10 dark:text-accent-cyan">
          🎁 {t('card.rewardsAvailable', { n: card.rewards.available.length, reward: card.rewards.available[0]!.text })}
          {card.rewards.available[0]!.expiresAt ? ` · ${t('card.until', { date: new Date(card.rewards.available[0]!.expiresAt).toLocaleDateString(i18n.language) })}` : ''}
        </Link>
      ) : null}
      {!ended ? <WalletButtons token={c.token} available={card.wallet} online={c.freshness === 'fresh'} /> : null}
      <nav className="grid grid-cols-3 gap-2 pt-1" aria-label={t('nav.card')}>
        <Link to={`${base}/rewards`} className="flex min-h-12 items-center justify-center rounded-xl border border-charcoal/10 bg-white px-2 text-sm font-medium transition hover:border-brand-600 dark:border-white/10 dark:bg-charcoal-soft">
          {t('nav.rewards')}
        </Link>
        <Link to={`${base}/history`} className="flex min-h-12 items-center justify-center rounded-xl border border-charcoal/10 bg-white px-2 text-sm font-medium transition hover:border-brand-600 dark:border-white/10 dark:bg-charcoal-soft">
          {t('nav.history')}
        </Link>
        <Link to={`${base}/info`} className="flex min-h-12 items-center justify-center rounded-xl border border-charcoal/10 bg-white px-2 text-sm font-medium transition hover:border-brand-600 dark:border-white/10 dark:bg-charcoal-soft">
          {t('nav.info')}
        </Link>
      </nav>
      {new URLSearchParams(window.location.search).has('welcome') ? <p role="status" className="rounded-lg bg-success-600/10 p-3">{t('join.welcome')}</p> : null}
      <InstallPrompt opens={c.item?.opens ?? 0} welcome={new URLSearchParams(window.location.search).has('welcome')} />
      <footer className="flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
        <span>{c.savedAt ? t('card.updated', { time: new Date(c.savedAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) }) : null}</span>
        {confirmRemove ? (
          <span className="flex gap-2">
            <button
              type="button"
              className="min-h-12 px-2 text-danger-600 underline"
              onClick={() =>
                void c.remove().then(() => {
                  navigate('/', true);
                })
              }
            >
              {t('card.removeConfirm')}
            </button>
            <button type="button" className="min-h-12 px-2 underline" onClick={() => setConfirmRemove(false)}>
              {t('common.cancel')}
            </button>
          </span>
        ) : (
          <button type="button" className="min-h-12 px-2 underline" onClick={() => setConfirmRemove(true)}>
            {t('card.remove')}
          </button>
        )}
      </footer>
      {full && qr ? <QrFullScreen value={qr} memberCode={card.customer.memberCode} onClose={() => setFull(false)} /> : null}
    </Page>
  );
}
