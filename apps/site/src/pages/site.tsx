/**
 * Page templates of the public website (plan §P15.3, §P15.5), rendered to static HTML at build time with
 * react-dom/server. No React reaches the browser: interactive parts are `data-island` elements wired by
 * the small vanilla script in src/client (menu, price toggle, contact form, story, 3D hero). Category
 * pages come from ONE generic template and the category data; no category-code conditional anywhere.
 *
 * Design (ADR 0019): the paper stamp card, reinvented. Warm paper, ink and one stamp red; a display
 * grotesque; tickets, stamps and cards as the visual language instead of generic icon tiles. Motion is
 * CSS (stamps pressing, scroll-driven reveals) plus a lazily loaded WebGL hero on large screens; all of
 * it stops under prefers-reduced-motion. Logical properties only (RTL-safe); no letter-spacing on Arabic.
 */
export type { PageContext } from './shared/context.js';
export { slugOf, signupUrl, planLines, price } from './shared/context.js';
export { Logo } from './shared/ui.js';
export { OG_IMAGE } from './shared/shell.js';
export { Home } from './home.js';
export { Features } from './features.js';
export { HowItWorks } from './how-it-works.js';
export { Business } from './business.js';
export { Pricing } from './pricing.js';
export { Customers } from './customers.js';
export { Contact } from './contact.js';
export { Legal } from './legal.js';
export { NotFound } from './not-found.js';
