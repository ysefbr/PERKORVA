import { Alert, Button } from '@lp/ui';
import { QRCode } from '@lp/ui/qr';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Handoff } from '../../lib/types.js';

const VISIBLE_MS = 2 * 60_000;

/**
 * Full-panel handoff QR (B-06): the customer scans the one-time card link with their phone camera.
 * The link is shown once and hidden after 2 minutes (it is never stored on our side, ADR 0007).
 */
export function HandoffPanel({ handoff, name, after }: { handoff: Handoff; name: string; after: ReactNode }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, []);
  const url = handoff.cardLinkUrl;

  if (!url) return <Alert tone="info">{t('customers.handoff.redacted')}</Alert>;
  if (!visible) {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="info">{t('customers.handoff.hidden')}</Alert>
        {after}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <p className="text-lg font-semibold">{t('customers.handoff.title', { name })}</p>
      <QRCode value={url} label={t('customers.handoff.qrLabel')} className="w-full max-w-xs rounded-lg" />
      <p>{t('customers.handoff.instructions')}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(url).then(() => setCopied(true));
          }}
        >
          {copied ? t('customers.handoff.copied') : t('customers.handoff.copy')}
        </Button>
        <Button onClick={() => setVisible(false)}>{t('customers.handoff.done')}</Button>
      </div>
    </div>
  );
}
