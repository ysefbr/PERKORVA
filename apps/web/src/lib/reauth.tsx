import { Alert, Button, Dialog, Field, Input } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, isApiError } from './api.js';
import { errorMessage } from './forms.js';

/** Thrown when the person closes the password prompt; screens show nothing for it. */
export const REAUTH_CANCELLED = 'REAUTH_CANCELLED';
export const isCancelled = (e: unknown) => isApiError(e, REAUTH_CANCELLED);

function ReauthDialog({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const confirm = useMutation({
    mutationFn: () => api('/auth/reauthenticate', { method: 'POST', body: { password, ...(totp ? { totp } : {}) } }),
    onSuccess: onDone,
    onError: (e) => {
      if (isApiError(e, 'MFA_REQUIRED')) setNeedsTotp(true);
    },
  });
  return (
    <Dialog title={t('reauth.title')} onClose={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          confirm.mutate();
        }}
      >
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('reauth.body')}</p>
        {confirm.isError && !isApiError(confirm.error, 'MFA_REQUIRED') ? <Alert tone="danger">{errorMessage(t, confirm.error)}</Alert> : null}
        <Field id="reauth-password" label={t('fields.password')}>
          <Input id="reauth-password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {needsTotp ? (
          <Field id="reauth-totp" label={t('auth.signIn.totp')}>
            <Input id="reauth-totp" inputMode="numeric" autoComplete="one-time-code" value={totp} onChange={(e) => setTotp(e.target.value)} />
          </Field>
        ) : null}
        <div className="flex gap-3">
          <Button type="submit" disabled={!password || confirm.isPending}>
            {t('reauth.confirm')}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Sensitive actions answer 401 REAUTH_REQUIRED when the last password check is older than 10 minutes
 * (plan §4.3). `run(fn)` calls fn; on that error it asks for the password, then calls fn again.
 * Render `dialog` somewhere in the screen.
 */
export function useReauth(): { run: <T>(fn: () => Promise<T>) => Promise<T>; dialog: ReactNode } {
  const [pending, setPending] = useState<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (!isApiError(e, 'REAUTH_REQUIRED')) throw e;
      await new Promise<void>((resolve, reject) => setPending({ resolve, reject }));
      return fn();
    }
  }, []);
  const dialog = pending ? (
    <ReauthDialog
      onDone={() => {
        pending.resolve();
        setPending(null);
      }}
      onCancel={() => {
        pending.reject(new ApiError(0, REAUTH_CANCELLED, {}));
        setPending(null);
      }}
    />
  ) : null;
  return { run, dialog };
}
