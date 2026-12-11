/**
 * The site's only client code (plan §P15.2 "islands"): no framework, a few kilobytes. Each island is an
 * element with `data-island`, already rendered as HTML at build time; this script only adds behaviour.
 */
import { centreOffset, magnetPull, stickyVisible, tiltFrom } from './motion.js';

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

// How it works: the steps are stacked at every width; the step crossing the reading line picks the phone
// screen and fills the progress rail. Dots and steps also pick it by tap. Nothing cycles on its own (ADR 0025).
const story = document.querySelector<HTMLElement>('[data-island="story"]');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (story) {
  const phone = story.querySelector<HTMLElement>('[data-story-phone]');
  const steps = [...story.querySelectorAll<HTMLElement>('[data-step]')];
  const dots = [...story.querySelectorAll<HTMLButtonElement>('[data-story-dot]')];
  const replayStamps = () => {
    if (reduceMotion) return;
    for (const el of story.querySelectorAll<HTMLElement>('[data-screen="3"] .stamp-mark')) {
      el.classList.remove('stamp-mark');
      void el.getBoundingClientRect();
      el.classList.add('stamp-mark');
    }
  };
  const set = (n: string) => {
    const prev = phone?.getAttribute('data-story');
    phone?.setAttribute('data-story', n);
    for (const s of steps) s.toggleAttribute('data-active', s.dataset.step === n);
    for (const d of dots) d.setAttribute('aria-pressed', String(d.dataset.storyDot === n));
    story.style.setProperty('--progress', String(Number(n) / steps.length));
    if (n === '3' && prev !== '3') replayStamps();
  };
  story.setAttribute('data-story-ready', '');
  set('1');
  // The line that picks the step: mid-screen beside the sticky phone (lg), lower on smaller screens, where the phone
  // is pinned above the steps and they are read in the bottom part of the screen.
  const wide = matchMedia('(min-width: 1024px)');
  let byStep: IntersectionObserver | undefined;
  const observe = () => {
    byStep?.disconnect();
    byStep = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) set((e.target as HTMLElement).dataset.step ?? '1');
      },
      { rootMargin: wide.matches ? '-45% 0px -45% 0px' : '-68% 0px -30% 0px' },
    );
    for (const s of steps) byStep.observe(s);
  };
  observe();
  wide.addEventListener('change', observe);
  for (const s of steps) s.addEventListener('click', () => set(s.dataset.step ?? '1'));
  for (const d of dots) d.addEventListener('click', () => set(d.dataset.storyDot ?? '1'));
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

// Marquee pause: the band keeps moving until the visitor presses the button next to it.
const marqueeBtn = document.querySelector<HTMLButtonElement>('[data-island="marquee"]');
if (marqueeBtn) {
  marqueeBtn.addEventListener('click', () => {
    const paused = marqueeBtn.getAttribute('aria-pressed') !== 'true';
    marqueeBtn.setAttribute('aria-pressed', String(paused));
    marqueeBtn.setAttribute('aria-label', (paused ? marqueeBtn.dataset.play : marqueeBtn.dataset.pause) ?? '');
    marqueeBtn.parentElement?.classList.toggle('is-paused', paused);
  });
}

// Phone sign-up bar: shown once the hero buttons scroll away, hidden over the final CTA and the footer.
const stickyBar = document.querySelector<HTMLElement>('[data-island="sticky-cta"]');
const heroCtas = document.querySelector('[data-hero-ctas]');
if (stickyBar && heroCtas && 'IntersectionObserver' in window) {
  const band = document.querySelector('[data-cta-band]');
  const footer = document.querySelector('footer');
  const phone = matchMedia('(max-width: 639px)');
  const seen = { heroAbove: false, bandVisible: false, footerVisible: false };
  const update = () => {
    stickyBar.hidden = !(phone.matches && stickyVisible(seen));
  };
  const watch = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.target === heroCtas) seen.heroAbove = !e.isIntersecting && e.boundingClientRect.bottom < 0;
      else if (e.target === band) seen.bandVisible = e.isIntersecting;
      else seen.footerVisible = e.isIntersecting;
    }
    update();
  });
  for (const el of [heroCtas, band, footer]) if (el) watch.observe(el);
  phone.addEventListener('change', update);
}

// Card colour swatches: a radiogroup (arrow keys move and select) that re-tints the front card of the fan.
const swatches = document.querySelector<HTMLElement>('[data-island="swatches"]');
const toneTarget = document.querySelector<HTMLElement>('[data-tone-target]');
if (swatches && toneTarget) {
  const radios = [...swatches.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const pick = (r: HTMLButtonElement, focus: boolean) => {
    for (const x of radios) {
      x.setAttribute('aria-checked', String(x === r));
      x.tabIndex = x === r ? 0 : -1;
    }
    toneTarget.dataset.tone = r.dataset.tone ?? 'stamp';
    // Bring the recoloured card to the front of the fan.
    for (const c of document.querySelectorAll('[data-fan-card]')) c.removeAttribute('data-active');
    if (focus) r.focus();
  };
  for (const r of radios) r.addEventListener('click', () => pick(r, false));
  swatches.addEventListener('keydown', (e) => {
    const i = radios.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const fwd = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = document.documentElement.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const n = radios.length;
    const to = e.key === fwd || e.key === 'ArrowDown' ? (i + 1) % n : e.key === back || e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    pick(radios[to]!, true);
  });
  swatches.hidden = false;
}

// Business types: the preview card takes the sample business name of the hovered or focused row.
const typePreview = document.querySelector<HTMLElement>('[data-type-preview]');
const typeName = typePreview?.querySelector<HTMLElement>('[data-card-business]');
if (typePreview && typeName) {
  for (const row of document.querySelectorAll<HTMLElement>('[data-preview-name]')) {
    const show = () => {
      const name = row.dataset.previewName ?? '';
      if (typeName.textContent === name) return;
      typeName.textContent = name;
      if (reduceMotion) return;
      typePreview.classList.remove('flip');
      void typePreview.offsetWidth;
      typePreview.classList.add('flip');
    };
    row.addEventListener('mouseenter', show);
    row.addEventListener('focus', show);
  }
}

// Pointer effects (fine pointers, motion allowed): tickets tilt, trial buttons lean in, plan cards catch a spotlight.
// They only write CSS custom properties; styles.css does the rest. Tilt and magnet listen on the parent, which does
// not move: listening on the moving element itself would lose the pointer at its edges and make it jitter.
if (!reduceMotion && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const rtl = document.documentElement.dir === 'rtl';
  const onPointer = (host: HTMLElement, box: HTMLElement, move: (e: PointerEvent, r: DOMRect) => void, leave: () => void) => {
    let frame = 0;
    host.addEventListener('pointermove', (e) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => move(e, box.getBoundingClientRect()));
    });
    host.addEventListener('pointerleave', () => {
      cancelAnimationFrame(frame);
      leave();
    });
  };
  for (const el of document.querySelectorAll<HTMLElement>('[data-tilt]'))
    onPointer(
      el.parentElement ?? el,
      el.parentElement ?? el,
      (e, r) => {
        const { rx, ry } = tiltFrom(r, e.clientX, e.clientY, 6, rtl);
        el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      },
      () => {
        el.style.removeProperty('--rx');
        el.style.removeProperty('--ry');
      },
    );
  for (const el of document.querySelectorAll<HTMLElement>('[data-magnet]'))
    onPointer(
      el.parentElement ?? el,
      el,
      (e, r) => {
        const { dx, dy } = magnetPull(r, e.clientX, e.clientY, 6);
        el.style.setProperty('--mgx', `${dx.toFixed(1)}px`);
        el.style.setProperty('--mgy', `${dy.toFixed(1)}px`);
      },
      () => {
        el.style.removeProperty('--mgx');
        el.style.removeProperty('--mgy');
      },
    );
  for (const el of document.querySelectorAll<HTMLElement>('[data-spotlight]'))
    onPointer(
      el,
      el,
      (e, r) => {
        el.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
        el.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
        el.setAttribute('data-lit', '');
      },
      () => el.removeAttribute('data-lit'),
    );
}

// Pricing on phones: the plan carousel opens on the featured plan. Done as the list comes near the viewport (the
// observer hands over its boxes), not at load: reading layout during start-up would force a full-page layout.
if (matchMedia('(max-width: 767px)').matches && 'IntersectionObserver' in window) {
  const centre = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        centre.unobserve(e.target);
        const list = e.target.parentElement;
        if (!list) continue;
        const lr = list.getBoundingClientRect();
        const by = centreOffset(list, { offsetLeft: e.boundingClientRect.left - lr.left, offsetWidth: e.boundingClientRect.width });
        if (by !== null) list.scrollBy({ left: by, behavior: 'auto' });
      }
    },
    { rootMargin: '0px 0px 400px 0px' },
  );
  for (const card of document.querySelectorAll('li[data-featured]')) centre.observe(card);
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
