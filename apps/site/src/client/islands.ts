/**
 * The site's only client code (plan §P15.2 "islands"): no framework, a few kilobytes. Each island is an
 * element with `data-island`, already rendered as HTML at build time; this script only adds behaviour.
 */
interface TurnstileApi {
  render(el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; 'expired-callback'?: () => void }): string;
  reset(id?: string): void;
}

// Header scroll elevation
const header = document.querySelector<HTMLElement>('[data-island="header"]');
if (header) {
  const syncHeader = () => header.toggleAttribute('data-scrolled', window.scrollY > 12);
  syncHeader();
  window.addEventListener('scroll', syncHeader, { passive: true });
}

// Mobile menu (animated grid drawer on <1024px)
const wideNav = matchMedia('(min-width: 1024px)');
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-island="menu"]')) {
  const nav = document.getElementById(btn.getAttribute('aria-controls') ?? '');
  const setOpen = (open: boolean) => {
    btn.setAttribute('aria-expanded', String(open));
    nav?.setAttribute('data-open', String(open));
    if (nav) nav.inert = !wideNav.matches && !open;
  };
  setOpen(false);
  btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));
  for (const a of nav?.querySelectorAll('a') ?? []) a.addEventListener('click', () => setOpen(false));
  wideNav.addEventListener('change', () => {
    if (wideNav.matches && nav) nav.inert = false;
    else setOpen(false);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') setOpen(false);
  });
}

// Light / dark toggle: flips the effective theme and remembers the choice (localStorage, no cookie).
const THEME_KEY = 'perkorva.theme';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => document.documentElement.dataset.theme === 'dark';
const themeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-island="theme"]')];
const syncAppLinks = () => {
  const chosen = document.documentElement.dataset.theme;
  if (chosen !== 'light' && chosen !== 'dark') return;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href*="/sign-in"], a[href*="/register"]')) {
    try {
      const u = new URL(a.href, window.location.origin);
      if (u.origin !== window.location.origin) {
        u.searchParams.set('theme', chosen);
        a.href = u.toString();
      }
    } catch {
      // ignore invalid URLs
    }
  }
};
const syncThemeColor = () => {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark() ? '#14161b' : '#f5f5f5');
};
const syncTheme = () => {
  for (const b of themeButtons) b.setAttribute('aria-pressed', String(isDark()));
  syncThemeColor();
  syncAppLinks();
  document.dispatchEvent(new CustomEvent('perkorva:theme'));
};
for (const b of themeButtons) {
  b.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    b.classList.remove('is-spinning');
    void b.offsetWidth;
    b.classList.add('is-spinning');
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
    syncTheme();
  });
}
darkQuery.addEventListener('change', syncTheme);
syncTheme();

// Monthly / yearly prices
for (const group of document.querySelectorAll<HTMLElement>('[data-island="price-toggle"]')) {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[data-interval]')];
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const interval = b.dataset.interval;
      for (const x of buttons) x.setAttribute('aria-checked', String(x === b));
      for (const p of document.querySelectorAll<HTMLElement>('[data-interval-price]')) {
        const show = p.dataset.intervalPrice === interval;
        p.hidden = !show;
        if (show) {
          p.classList.remove('price-swap');
          void p.offsetWidth;
          p.classList.add('price-swap');
        }
      }
    });
  }
}

// Contact form (P15.4): Turnstile, then POST /public/contact; the direct contacts stay visible.
const form = document.querySelector<HTMLFormElement>('form[data-island="contact"]');
if (form) {
  const show = (name: string | null) => {
    for (const m of form.querySelectorAll<HTMLElement>('[data-msg]')) m.hidden = m.dataset.msg !== name;
  };
  let token = '';
  let widget: string | undefined;
  const slot = form.querySelector<HTMLElement>('[data-turnstile]');
  const w = window as unknown as { turnstile?: TurnstileApi };
  const mount = () => {
    if (!slot || !w.turnstile || widget) return;
    widget = w.turnstile.render(slot, { sitekey: form.dataset.sitekey ?? '', callback: (t) => (token = t), 'expired-callback': () => (token = '') });
  };
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async = true;
  s.onload = mount;
  document.head.appendChild(s);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    show(null);
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const body: Record<string, string> = { name: data.name ?? '', businessName: data.businessName ?? '', email: data.email ?? '', message: data.message ?? '', locale: data.locale ?? 'fr', turnstileToken: token };
    if (data.categoryCode) body.categoryCode = data.categoryCode;
    if (data.phone?.trim()) body.phone = data.phone.trim();
    if (!form.checkValidity() || !token) {
      show('invalid');
      return;
    }
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = button.dataset.sending ?? label;
    try {
      const res = await fetch(`${form.dataset.api ?? ''}/api/v1/public/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' });
      if (res.status === 202) {
        form.reset();
        show('sent');
      } else show(res.status === 400 ? 'invalid' : 'failed');
    } catch {
      show('failed');
    } finally {
      button.disabled = false;
      button.textContent = label;
      token = '';
      w.turnstile?.reset(widget);
    }
  });
}

// How it works: wide screens track vertical step scroll; narrow screens sync horizontal carousel
// swipes & step/dot taps with StoryPhone while falling back to a gentle cycle when idle.
const story = document.querySelector<HTMLElement>('[data-island="story"]');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (story) {
  const phone = story.querySelector<HTMLElement>('[data-story-phone]');
  const steps = [...story.querySelectorAll<HTMLElement>('[data-step]')];
  const dots = [...story.querySelectorAll<HTMLButtonElement>('[data-story-dot]')];
  const stepList = story.querySelector<HTMLElement>('[data-story-steps]');
  const replayStamps = () => {
    if (reduceMotion) return;
    for (const el of story.querySelectorAll<HTMLElement>('[data-screen="3"] .stamp-mark')) {
      el.classList.remove('stamp-mark');
      void el.getBoundingClientRect();
      el.classList.add('stamp-mark');
    }
  };
  let manualPauseUntil = 0;
  const set = (n: string) => {
    const prev = phone?.getAttribute('data-story');
    phone?.setAttribute('data-story', n);
    for (const s of steps) s.toggleAttribute('data-active', s.dataset.step === n);
    for (const d of dots) d.setAttribute('aria-pressed', String(d.dataset.storyDot === n));
    if (n === '3' && prev !== '3') replayStamps();
  };
  const wide = matchMedia('(min-width: 1024px)');
  story.setAttribute('data-story-ready', '');
  set('1');
  const byStep = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) set((e.target as HTMLElement).dataset.step ?? '1');
  }, { rootMargin: '-45% 0px -45% 0px' });
  const byCarousel = stepList
    ? new IntersectionObserver(
        (entries) => {
          if (wide.matches) return;
          for (const e of entries) {
            if (e.isIntersecting) {
              manualPauseUntil = performance.now() + 5000;
              set((e.target as HTMLElement).dataset.step ?? '1');
            }
          }
        },
        { root: stepList, threshold: 0.65 },
      )
    : null;
  let timer: number | undefined;
  const cycle = new IntersectionObserver(([e]) => {
    window.clearInterval(timer);
    timer = undefined;
    if (!e?.isIntersecting || wide.matches || reduceMotion) return;
    timer = window.setInterval(() => {
      if (performance.now() < manualPauseUntil) return;
      const cur = Number(phone?.dataset.story ?? '1');
      set(String((cur % 3) + 1));
    }, 3200);
  });
  for (const d of dots) {
    d.addEventListener('click', () => {
      manualPauseUntil = performance.now() + 8000;
      const n = d.dataset.storyDot ?? '1';
      set(n);
      const target = steps.find((s) => s.dataset.step === n);
      if (target && stepList && !wide.matches) {
        const lr = stepList.getBoundingClientRect();
        const tr = target.getBoundingClientRect();
        stepList.scrollBy({ left: tr.left + tr.width / 2 - (lr.left + lr.width / 2), behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    });
  }
  for (const s of steps) {
    s.addEventListener('click', () => {
      manualPauseUntil = performance.now() + 8000;
      set(s.dataset.step ?? '1');
    });
  }
  const apply = () => {
    byStep.disconnect();
    byCarousel?.disconnect();
    if (wide.matches) for (const s of steps) byStep.observe(s);
    else if (byCarousel) for (const s of steps) byCarousel.observe(s);
  };
  apply();
  wide.addEventListener('change', apply);
  if (phone) cycle.observe(phone);
}

// Interactive stacked card fan: tap an exposed card to bring it forward, or tap the front card to cycle.
for (const fan of document.querySelectorAll<HTMLElement>('[data-island="fan"]')) {
  const cards = [...fan.querySelectorAll<HTMLElement>('[data-fan-card]')];
  for (const [idx, c] of cards.entries()) {
    c.addEventListener('click', () => {
      const current = cards.findIndex((x) => x.hasAttribute('data-active'));
      const frontIdx = current === -1 ? cards.length - 1 : current;
      const nextIdx = idx === frontIdx ? (frontIdx + 1) % cards.length : idx;
      for (const x of cards) x.removeAttribute('data-active');
      cards[nextIdx]?.setAttribute('data-active', '');
    });
  }
}

// Viewport scroll reveals (works on iOS Safari, Android Chrome, and batches mobile horizontal carousels).
if (!reduceMotion && 'IntersectionObserver' in window) {
  document.documentElement.dataset.anim = '1';
  const revealObs = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.setAttribute('data-in', '');
        revealObs.unobserve(e.target);
        const parent = e.target.parentElement;
        if (parent && parent.scrollWidth > parent.clientWidth + 4) {
          for (const sib of parent.querySelectorAll(':scope > .reveal')) {
            sib.setAttribute('data-in', '');
            revealObs.unobserve(sib);
          }
        }
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -4% 0px' },
  );
  for (const el of document.querySelectorAll('.reveal, .fan-scroll')) revealObs.observe(el);
}

// 3D hero: three.js is a separate lazy chunk (~145 KB gzip, seconds of main-thread work on a mid-range
// phone), loaded only when motion is allowed and Save-Data is off. From 900 px wide it loads after
// load + idle. On phones it waits for the visitor's first interaction (scroll, touch, key), so it never
// competes with the first paint or the first tap (TBT/INP); the static CSS card is shown until then.
const stage = document.querySelector<HTMLElement>('[data-island="hero3d"]');
const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
if (stage && !saveData && !reduceMotion) {
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    void import('./hero3d.js').then((m) => m.mountHero(stage)).catch(() => undefined);
  };
  const idle = (f: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(f, { timeout: 1200 }) : setTimeout(f, 150));
  const afterLoad = (f: () => void) => (document.readyState === 'complete' ? f() : window.addEventListener('load', f, { once: true }));
  if (window.matchMedia('(min-width: 900px)').matches) afterLoad(() => idle(start));
  else {
    const events = ['scroll', 'pointerdown', 'touchstart', 'keydown'] as const;
    const onFirst = () => {
      for (const e of events) window.removeEventListener(e, onFirst);
      afterLoad(() => idle(start));
    };
    for (const e of events) window.addEventListener(e, onFirst, { once: true, passive: true });
  }
}

// Error tracking, only when configured (§27.4); the SDK is a separate chunk.
const dsn = document.documentElement.dataset.sentryDsn;
if (dsn) {
  void Promise.all([import('@sentry/browser'), import('@lp/ui/error-reporting')]).then(([Sentry, { scrubBrowserEvent }]) =>
    Sentry.init({
      dsn,
      environment: document.documentElement.dataset.env ?? 'production',
      tracesSampleRate: 0,
      initialScope: { tags: { app: 'site' } },
      beforeBreadcrumb: () => null,
      beforeSend: (event) => scrubBrowserEvent(event),
    }),
  );
}
