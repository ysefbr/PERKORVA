import { Alert, Button, Dialog, Field, Input } from '@lp/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** Small shared pieces of the platform console. */

export function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col justify-between gap-2 rounded-2xl border border-charcoal/10 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-charcoal-soft">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{label}</span>
        <span className="size-2 rounded-full bg-brand-600 dark:bg-accent-cyan" aria-hidden="true" />
      </div>
      <span className="text-3xl font-bold tracking-tight tabular-nums" dir="ltr">
        {value}
      </span>
      {hint ? <span className="text-xs text-neutral-500 dark:text-neutral-400">{hint}</span> : null}
    </div>
  );
}

/** Asks for a reason (≥ min characters) before a sensitive action; `onConfirm` receives it. */
export function ReasonDialog({
  title,
  body,
  min = 5,
  confirmLabel,
  danger = false,
  pending = false,
  error,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  body?: ReactNode;
  min?: number;
  confirmLabel: string;
  danger?: boolean;
  pending?: boolean;
  error?: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {body ? <div className="text-sm">{body}</div> : null}
        {children}
        <Field id="rd-reason" label={t('common.reason')} hint={t('p10.reasonMin', { count: min })}>
          <Input id="rd-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex gap-3">
          <Button variant={danger ? 'danger' : 'primary'} disabled={reason.trim().length < min || pending} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Localized value of a {fr, ar, en} object, falling back to French. */
export const loc = (v: { fr: string; ar?: string; en?: string } | null | undefined, lang: string) => (v ? ((v as Record<string, string | undefined>)[lang] ?? v.fr) : '');
