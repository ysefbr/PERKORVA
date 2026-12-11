import type { PageContext } from '../shared/context.js';
import { signupUrl, useC } from '../shared/context.js';
import { Cta } from '../shared/ui.js';

/** Phones only: a sign-up bar shown by the island once the hero buttons are gone, hidden over the final CTA and footer. */
export function StickyCta({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  return (
    <div
      data-island="sticky-cta"
      hidden
      className="sticky-cta fixed inset-x-0 bottom-0 z-40 border-t border-ink/10 bg-paper/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-sm sm:hidden dark:border-night-line dark:bg-night/95"
    >
      <Cta href={signupUrl(ctx.locale)} variant="stamp" className="w-full">
        {c.nav.startTrial}
      </Cta>
    </div>
  );
}
