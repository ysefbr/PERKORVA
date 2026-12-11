/** Pure helpers for the Home interactions: the islands read the DOM, call these, and write CSS custom properties. */

export type Box = { left: number; top: number; width: number; height: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Degrees to lean an element toward the pointer, each axis within ±maxDeg; the sideways lean mirrors in RTL. */
export function tiltFrom(rect: Box, x: number, y: number, maxDeg: number, rtl: boolean): { rx: number; ry: number } {
  const px = clamp((x - rect.left) / rect.width - 0.5, -0.5, 0.5);
  const py = clamp((y - rect.top) / rect.height - 0.5, -0.5, 0.5);
  const ry = px * 2 * maxDeg * (rtl ? -1 : 1);
  const rx = -py * 2 * maxDeg;
  // `+ 0` turns -0 into 0, so a centred pointer reads as no lean at all.
  return { rx: rx + 0, ry: ry + 0 };
}

/** Pixels to move a button toward a near pointer (at most `max`); nothing once the pointer is a button size away. */
export function magnetPull(rect: Box, x: number, y: number, max: number): { dx: number; dy: number } {
  const dx = x - (rect.left + rect.width / 2);
  const dy = y - (rect.top + rect.height / 2);
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || dist > Math.max(rect.width, rect.height)) return { dx: 0, dy: 0 };
  const k = Math.min(0.35, max / dist);
  return { dx: dx * k, dy: dy * k };
}

/** The phone sign-up bar shows once the hero buttons have scrolled away, and not over the final CTA or the footer. */
export function stickyVisible(s: { heroAbove: boolean; bandVisible: boolean; footerVisible: boolean }): boolean {
  return s.heroAbove && !s.bandVisible && !s.footerVisible;
}

/**
 * How far to scroll a horizontal list so a card sits in its middle (`offsetLeft`: the card's start measured from the
 * list's visible left edge), or null when the list does not overflow.
 */
export function centreOffset(list: { scrollWidth: number; clientWidth: number }, card: { offsetLeft: number; offsetWidth: number }): number | null {
  if (list.scrollWidth <= list.clientWidth) return null;
  return card.offsetLeft + card.offsetWidth / 2 - list.clientWidth / 2;
}
