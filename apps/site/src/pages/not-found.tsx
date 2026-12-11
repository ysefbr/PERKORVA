import { SITE } from '../env.js';
import { href, signupUrl, useC, type PageContext } from './shared/context.js';
import { Container, Cta, DISPLAY, MUTED } from './shared/ui.js';
import { InkMark } from './shared/art.js';
import { Shell } from './shared/shell.js';

export function NotFound({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={`${c.notFound.title} — ${SITE.product}`} description={c.notFound.text} noindex>
      <section className="py-24">
        <Container className="flex max-w-2xl flex-col items-center gap-6 text-center">
          <div className="relative" dir="ltr">
            <p className="font-display text-[clamp(6rem,20vw,11rem)] font-extrabold leading-none tracking-[-0.06em]">404</p>
            <InkMark className="stamp-mark absolute -end-6 -top-4 size-24 [--tilt:14deg]" />
          </div>
          <h1 className={`${DISPLAY} text-4xl sm:text-5xl`}>{c.notFound.title}</h1>
          <p className={`text-lg ${MUTED}`}>{c.notFound.text}</p>
          <div className="no-scrollbar max-sm:-mx-5 max-sm:px-5 flex flex-nowrap gap-2.5 self-stretch overflow-x-auto pb-1 sm:flex-wrap sm:justify-center sm:gap-3 sm:self-auto sm:overflow-visible sm:pb-0">
            <Cta href={signupUrl(ctx.locale)} variant="stamp">
              {c.notFound.signup}
            </Cta>
            <Cta href={href(ctx.locale, '')} variant="secondary">
              {c.notFound.home}
            </Cta>
          </div>
        </Container>
      </section>
    </Shell>
  );
}
