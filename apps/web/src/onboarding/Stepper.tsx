import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { prevStep, STEPS, stepperIndex, VISIBLE_STEPS, type Step } from './flow.js';

export { STEPS, type Step };

/** URL of a wizard step: the first two run before the business exists. */
export const stepPath = (step: Step, slug: string | undefined) =>
  step === 'category' ? '/onboarding' : step === 'business' ? '/onboarding/business' : `/t/${slug ?? ''}/onboarding/${step}`;

/**
 * Wizard progress (§14.1, B-02) with a Back link to the nearest earlier step that can still be changed
 * (see prevStep). `status` is the business status; omit it before the business exists.
 */
export function Stepper({ current, slug, status = 'pending', onBack }: { current: Step; slug?: string | undefined; status?: string | undefined; onBack?: (() => void) | undefined }) {
  const { t } = useTranslation();
  const index = stepperIndex(current);
  const back = prevStep(current, status);
  return (
    <div className="mb-6 flex flex-col items-start gap-3">
      {back ? (
        <Link
          to={stepPath(back, slug)}
          onClick={onBack}
          className="-ms-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-neutral-600 transition hover:bg-charcoal/5 hover:text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 rtl:-scale-x-100" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          {t('common.back')}
        </Link>
      ) : null}
      <ol className="flex flex-wrap gap-2 text-sm" aria-label={t('onboarding.progress')}>
        {VISIBLE_STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={i === index ? 'step' : undefined}
            className={`rounded-full px-3 py-1 ${i === index ? 'bg-brand-600 text-white' : i < index ? 'bg-brand-50 text-brand-700' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}
          >
            {i + 1}. {t(`onboarding.steps.${s}`)}
          </li>
        ))}
      </ol>
    </div>
  );
}
