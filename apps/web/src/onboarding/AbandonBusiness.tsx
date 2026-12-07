import { Alert, Button, Dialog } from '@lp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/forms.js';
import { keys } from '../lib/queries.js';

/**
 * "Delete this business" for a business whose setup never reached a trial or a payment
 * (DELETE /t/{slug}/onboarding archives it and frees one of the owner's pending slots).
 */
export function AbandonBusiness({ slug, name }: { slug: string; name: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => api(`/t/${slug}/onboarding`, { method: 'DELETE' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: keys.me });
      void navigate('/', { replace: true });
    },
  });
  return (
    <div className="mt-8 border-t border-charcoal/10 pt-4 dark:border-white/10">
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 cursor-pointer text-sm text-danger-600 underline underline-offset-2">
        {t('onboarding.abandon.action')}
      </button>
      {open ? (
        <Dialog title={t('onboarding.abandon.title', { name })} onClose={() => setOpen(false)}>
          <p>{t('onboarding.abandon.body')}</p>
          {remove.isError ? <Alert tone="danger">{errorMessage(t, remove.error)}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {t('onboarding.abandon.confirm')}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
