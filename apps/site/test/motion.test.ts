import { describe, expect, it } from 'vitest';
import { centreOffset, magnetPull, stickyVisible, tiltFrom } from '../src/client/motion.js';

/** Pure helpers behind the Home interactions (the islands only read the DOM and write CSS custom properties). */
const rect = { left: 100, top: 100, width: 200, height: 100 };

describe('tilt', () => {
  it('leans fully toward a pointer at the far edge, and no further beyond it', () => {
    expect(tiltFrom(rect, 300, 150, 6, false).ry).toBe(6);
    expect(tiltFrom(rect, 900, 150, 6, false).ry).toBe(6);
    expect(tiltFrom(rect, 100, 150, 6, false).ry).toBe(-6);
    expect(tiltFrom(rect, 200, 100, 6, false).rx).toBe(6);
    expect(tiltFrom(rect, 200, 150, 6, false)).toEqual({ rx: 0, ry: 0 });
  });

  it('mirrors the sideways lean in right-to-left pages', () => {
    expect(tiltFrom(rect, 300, 150, 6, true).ry).toBe(-6);
  });
});

describe('magnet', () => {
  it('does not move when the pointer is farther than one button size from the centre', () => {
    expect(magnetPull(rect, 200 + 201, 150, 8)).toEqual({ dx: 0, dy: 0 });
  });

  it('pulls toward a near pointer, never more than the maximum', () => {
    const { dx, dy } = magnetPull(rect, 290, 190, 8);
    expect(dx).toBeGreaterThan(0);
    expect(dy).toBeGreaterThan(0);
    expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(8 + 1e-9);
  });
});

describe('sticky sign-up bar', () => {
  it('shows only once the hero buttons are above the viewport and neither the final CTA nor the footer shows', () => {
    for (const heroAbove of [true, false])
      for (const bandVisible of [true, false])
        for (const footerVisible of [true, false])
          expect(stickyVisible({ heroAbove, bandVisible, footerVisible }), JSON.stringify({ heroAbove, bandVisible, footerVisible })).toBe(heroAbove && !bandVisible && !footerVisible);
  });
});

describe('pricing carousel', () => {
  it('does nothing when the list does not overflow', () => {
    expect(centreOffset({ scrollWidth: 400, clientWidth: 400 }, { offsetLeft: 0, offsetWidth: 300 })).toBeNull();
  });

  it('scrolls by the distance between the card centre and the list centre', () => {
    expect(centreOffset({ scrollWidth: 1000, clientWidth: 400 }, { offsetLeft: 500, offsetWidth: 300 })).toBe(450);
  });
});
