import { useTranslation } from 'react-i18next';

/** Wizard steps (§14.1, B-02): the last one activates the program. */
export const STEPS = ['category', 'business', 'details', 'services', 'plan', 'loyalty', 'team', 'finish'] as const;
export type Step = (typeof STEPS)[number];

export function Stepper({ current }: { current: Step }) {
  const { t } = useTranslation();
  const index = STEPS.indexOf(current);
  return (
    <ol className="mb-6 flex flex-wrap gap-2 text-sm" aria-label={t('onboarding.progress')}>
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === index ? 'step' : undefined}
          className={`rounded-full px-3 py-1 ${i === index ? 'bg-brand-600 text-white' : i < index ? 'bg-brand-50 text-brand-700' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}
        >
          {i + 1}. {t(`onboarding.steps.${s}`)}
        </li>
      ))}
    </ol>
  );
}
