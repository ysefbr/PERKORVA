/** Whether `path` is `base` itself or a page under it (not a lookalike such as `/billingx`). */
const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/**
 * How the app shell treats the current page. Setup (onboarding) has no menu. Billing hides the menu
 * only while the business is still being set up (pending), where it stays reachable for a first
 * purchase; a running business keeps its menu there. A pending owner elsewhere is sent to setup.
 */
export function shellMode(pathname: string, slug: string, status: string, role: string): { hideNav: boolean; toOnboarding: boolean } {
  const onboarding = under(pathname, `/t/${slug}/onboarding`);
  const billing = under(pathname, `/t/${slug}/billing`);
  const pending = status === 'pending';
  return {
    hideNav: onboarding || (billing && pending),
    toOnboarding: pending && role === 'owner' && !onboarding && !billing,
  };
}
