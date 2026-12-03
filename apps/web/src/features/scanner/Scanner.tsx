import { Alert, Badge, Button, Card, Input, ProgressDisplay, Spinner } from '@lp/ui';
import { progressLabel } from '../customers/LoyaltyTabs.js';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, isApiError } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can } from '../../lib/queries.js';
import type { CustomerListItem, QrResolution } from '../../lib/types.js';
import { startCamera, type Camera } from './camera.js';

const REPEAT_MS = 3000;

/** Manual search: name, phone digits or member code (also the fallback when the camera is denied). */
function ManualSearch() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const results = useQuery({
    queryKey: ['t', slug, 'customers', 'scan-search', q],
    queryFn: () => api<{ items: CustomerListItem[] }>(`/t/${slug}/customers?limit=10&q=${encodeURIComponent(q)}`),
    enabled: q.length > 0,
  });
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(text.trim());
        }}
      >
        <Input type="search" aria-label={t('customers.searchLabel')} placeholder={t('customers.searchPlaceholder')} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={!text.trim()}>
          {t('common.search')}
        </Button>
      </form>
      {results.isFetching ? <Spinner label={t('common.loading')} /> : null}
      {results.isError ? <Alert tone="danger">{errorMessage(t, results.error)}</Alert> : null}
      {results.data && !results.data.items.length ? (
        <p>
          {t('customers.noMatch')}{' '}
          {can(d, 'customers:create') ? (
            <Link className="underline" to={`/t/${slug}/customers/new${/\d{8,}/.test(q.replace(/\D/g, '')) ? `?phone=${encodeURIComponent(q)}` : ''}`}>
              {t('customers.register')}
            </Link>
          ) : null}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {results.data?.items.map((c) => (
          <li key={c.id}>
            <Link to={`/t/${slug}/customers/${c.id}`} className="flex min-h-12 items-center justify-between rounded-lg border border-neutral-200 px-3 dark:border-neutral-700">
              <span>{[c.firstName, c.lastName].filter(Boolean).join(' ')}</span>
              <span className="font-mono text-sm">{c.memberCode}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** B-04 Scanner (`/t/:slug/scan`, qr:resolve). Resolution never records a visit (that is B-08, P6). */
export function Scanner() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<Camera | null>(null);
  const last = useRef<{ value: string; at: number } | null>(null);
  const [cameraState, setCameraState] = useState<'starting' | 'on' | 'denied' | 'unavailable'>('starting');
  const [torch, setTorch] = useState(false);

  const resolve = useMutation({
    mutationFn: (payload: string) => api<QrResolution>(`/t/${slug}/qr/resolve?locale=${i18n.language}`, { method: 'POST', body: { payload } }),
  });
  const resolveRef = useRef(resolve.mutate);
  resolveRef.current = resolve.mutate;

  useEffect(() => {
    let cancelled = false;
    const onCode = (value: string) => {
      const now = Date.now();
      // The same code is ignored for 3 seconds (B-04), so one presentation is one lookup.
      if (last.current && last.current.value === value && now - last.current.at < REPEAT_MS) return;
      last.current = { value, at: now };
      navigator.vibrate?.(60);
      resolveRef.current(value);
    };
    startCamera(video.current!, onCode).then(
      (cam) => {
        if (cancelled) return cam.stop();
        camera.current = cam;
        setCameraState('on');
      },
      (e: Error) => {
        if (!cancelled) setCameraState(e.message === 'denied' ? 'denied' : 'unavailable');
      },
    );
    return () => {
      cancelled = true;
      camera.current?.stop();
      camera.current = null;
    };
  }, []);

  const err = resolve.error;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('scanner.title')}</h1>
        {cameraState === 'on' && camera.current?.torchAvailable ? (
          <Button
            variant="secondary"
            aria-pressed={torch}
            onClick={() => {
              const next = !torch;
              void camera.current?.setTorch(next).then(() => setTorch(next));
            }}
          >
            {t('scanner.torch')}
          </Button>
        ) : null}
      </div>

      <div className={`relative aspect-square overflow-hidden rounded-xl bg-black ${cameraState === 'denied' || cameraState === 'unavailable' ? 'hidden' : ''}`}>
        <video ref={video} muted playsInline className="size-full object-cover" aria-label={t('scanner.viewport')} />
        <div className="pointer-events-none absolute inset-[15%] rounded-lg border-4 border-white/70" aria-hidden="true" />
        {cameraState === 'starting' ? <p className="absolute inset-x-0 bottom-3 text-center text-white">{t('common.loading')}</p> : null}
      </div>
      {cameraState === 'on' ? <p className="text-center">{t('scanner.point')}</p> : null}
      {cameraState === 'denied' ? <Alert tone="warning">{t('scanner.denied')}</Alert> : null}
      {cameraState === 'unavailable' ? <Alert tone="warning">{t('scanner.unavailable')}</Alert> : null}

      {resolve.isPending ? <Spinner label={t('common.loading')} /> : null}
      {err ? (
        <Alert tone={isApiError(err, 'QR_NOT_FOUND') ? 'warning' : 'danger'}>
          {isApiError(err, 'QR_MALFORMED') && err.body.reason === 'card_link'
            ? t('scanner.cardLink')
            : isApiError(err, 'QR_MALFORMED')
              ? t('scanner.malformed')
              : isApiError(err, 'QR_NOT_FOUND')
                ? t('scanner.notFound')
                : errorMessage(t, err)}
        </Alert>
      ) : null}
      {resolve.isSuccess ? (
        <Card className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-semibold">
              {[resolve.data.customer.firstName, resolve.data.customer.lastName].filter(Boolean).join(' ')}{' '}
              {resolve.data.customer.status !== 'active' ? <Badge tone="danger">{t(`customers.status.${resolve.data.customer.status}`)}</Badge> : null}
            </p>
            <span className="font-mono">{resolve.data.customer.memberCode}</span>
          </div>
          {resolve.data.progress ? <ProgressDisplay earned={resolve.data.progress.earnedPoints} required={resolve.data.progress.requiredPoints} label={progressLabel(t, resolve.data.progress)} /> : null}
          {resolve.data.availableRewards.map((r) => (
            <p key={r.id} className="flex items-center gap-2">
              <Badge tone="success">{t('loyalty.rewardStatus.available')}</Badge> {r.text}
            </p>
          ))}
          {resolve.data.cooldownUntil ? <Alert tone="info">{t('scanner.cooldown', { time: new Date(resolve.data.cooldownUntil).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) })}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Link to={`/t/${slug}/customers/${resolve.data.customer.id}`} className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white">
              {t('customers.openProfile')}
            </Link>
            <Button
              variant="secondary"
              onClick={() => {
                resolve.reset();
                last.current = null;
              }}
            >
              {t('scanner.next')}
            </Button>
          </div>
        </Card>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('scanner.manual')}</h2>
        <ManualSearch />
      </section>
    </div>
  );
}
