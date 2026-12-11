import type { ReactNode } from 'react';
import { Languages, Mail, MessageCircle } from 'lucide-react';
import { SITE } from '../env.js';
import { useC, type PageContext } from './shared/context.js';
import { Container, DISPLAY, Icon, MUTED } from './shared/ui.js';
import { InkMark } from './shared/art.js';
import { breadcrumbLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { PageHero } from './shared/sections.js';

export function Contact({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const f = c.contact.fields;
  const input =
    'min-h-13 w-full rounded-xl bg-card px-4 text-base text-ink ring-1 ring-ink/15 outline-none transition focus:ring-2 focus:ring-stamp dark:bg-night dark:text-chalk dark:ring-night-line dark:focus:ring-ember';
  const field = (id: keyof typeof f, el: ReactNode, wide = false) => (
    <div className={`flex flex-col gap-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <label htmlFor={`c-${id}`} className="text-sm font-semibold">
        {f[id]}
      </label>
      {el}
    </div>
  );
  return (
    <Shell ctx={ctx} title={t(c.contact.title)} description={t(c.contact.description)} jsonLd={[breadcrumbLd(ctx, [[c.nav.contact, 'contact']])]}>
      <PageHero kicker={c.nav.contact} title={c.contact.heading} text={c.contact.intro} />
      <section className="py-16" aria-label={c.contact.heading}>
        <Container className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          <form data-island="contact" data-api={SITE.apiUrl} data-sitekey={SITE.turnstileSiteKey} noValidate className="grid min-w-0 gap-5 rounded-[1.75rem] bg-paper-2 p-6 sm:grid-cols-2 sm:p-9 dark:bg-night-2">
            {field('name', <input id="c-name" name="name" required maxLength={120} autoComplete="name" className={input} />)}
            {field('businessName', <input id="c-businessName" name="businessName" required maxLength={120} autoComplete="organization" className={input} />)}
            {field(
              'category',
              <select id="c-category" name="categoryCode" className={input}>
                <option value="">{f.categoryNone}</option>
                {ctx.snapshot.categories[ctx.locale].map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.name}
                  </option>
                ))}
              </select>,
            )}
            {field(
              'locale',
              <select id="c-locale" name="locale" defaultValue={ctx.locale} className={input}>
                <option value="fr">Français</option>
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>,
            )}
            {field('email', <input id="c-email" name="email" type="email" dir="ltr" required autoComplete="email" className={input} />)}
            {field('phone', <input id="c-phone" name="phone" type="tel" dir="ltr" autoComplete="tel" className={input} />)}
            {field('message', <textarea id="c-message" name="message" required maxLength={2000} rows={6} className={`${input} py-3`} />, true)}
            <div data-turnstile className="sm:col-span-2" />
            <p data-msg="invalid" hidden role="alert" className="rounded-xl bg-danger-600/10 p-3 text-danger-600 sm:col-span-2">
              {c.contact.invalid}
            </p>
            <p data-msg="sent" hidden role="status" className="rounded-xl bg-success-600/10 p-3 font-medium text-success-600 sm:col-span-2">
              {c.contact.sent}
            </p>
            <p data-msg="failed" hidden role="alert" className="rounded-xl bg-danger-600/10 p-3 text-danger-600 sm:col-span-2">
              {c.contact.failed}
            </p>
            <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
              <button type="submit" data-sending={c.contact.sending} className="min-h-13 rounded-full bg-ink px-9 font-semibold text-paper transition-colors hover:bg-stamp-ink disabled:opacity-60 dark:bg-chalk dark:text-night dark:hover:bg-ember">
                {c.contact.submit}
              </button>
              <p className={`text-sm ${MUTED}`}>{c.contact.stored}</p>
            </div>
          </form>
          <aside aria-labelledby="direct" className="relative h-fit min-w-0 overflow-hidden rounded-[1.75rem] bg-stamp-ink p-7 text-white sm:p-9 dark:bg-night-2 dark:text-chalk dark:ring-1 dark:ring-night-line">
            <InkMark className="absolute -bottom-10 -end-10 size-40 -rotate-12 opacity-90" />
            <h2 id="direct" className={`${DISPLAY} mb-8 text-3xl`}>
              {c.contact.directTitle}
            </h2>
            <ul className="relative flex flex-col gap-6">
              <li className="flex items-center gap-4">
                <span className="inline-flex size-11 items-center justify-center rounded-full ring-1 ring-paper/25">
                  <Icon icon={Mail} className="size-5" />
                </span>
                <span className="flex flex-col">
                  <span className="font-mono text-xs text-paper/70 dark:text-chalk/70">{c.contact.emailLabel}</span>
                  <a href={`mailto:${SITE.contactEmail}`} className="font-semibold underline-offset-4 hover:underline" dir="ltr">
                    {SITE.contactEmail}
                  </a>
                </span>
              </li>
              {SITE.whatsapp ? (
                <li className="flex items-center gap-4">
                  <span className="inline-flex size-11 items-center justify-center rounded-full ring-1 ring-paper/25">
                    <Icon icon={MessageCircle} className="size-5" />
                  </span>
                  <span className="flex flex-col">
                    <span className="font-mono text-xs text-paper/70 dark:text-chalk/70">{c.contact.whatsappLabel}</span>
                    <a href={`https://wa.me/${SITE.whatsapp}`} className="font-semibold underline-offset-4 hover:underline" dir="ltr">
                      +{SITE.whatsapp}
                    </a>
                  </span>
                </li>
              ) : null}
              <li className="flex items-center gap-4">
                <span className="inline-flex size-11 items-center justify-center rounded-full ring-1 ring-paper/25">
                  <Icon icon={Languages} className="size-5" />
                </span>
                <span>Français · العربية · English</span>
              </li>
            </ul>
          </aside>
        </Container>
      </section>
    </Shell>
  );
}
