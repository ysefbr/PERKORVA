import { describe, expect, it } from 'vitest';
import { clampCrop, containScale, coverScale, cropDrawRect, fitCrop, initialCrop, zoomCrop, zoomLimits } from '../src/logo-crop.js';

const F = 200; // frame size in px

describe('logo crop geometry', () => {
  it('starts with the image filling the frame, centred', () => {
    // 400×100 wide logo: height must reach the frame → scale 2
    expect(coverScale(400, 100, F)).toBe(2);
    expect(initialCrop(400, 100, F)).toEqual({ scale: 2, dx: 0, dy: 0 });
  });

  it('fit shows the whole image inside the frame, centred', () => {
    expect(containScale(400, 100, F)).toBe(0.5);
    expect(fitCrop(400, 100, F)).toEqual({ scale: 0.5, dx: 0, dy: 0 });
  });

  it('zoom runs from fit to four times fill', () => {
    expect(zoomLimits(400, 100, F)).toEqual({ min: 0.5, max: 8 });
  });

  it('a filled image cannot be dragged far enough to leave a gap', () => {
    // displayed 800×200: may slide 300px left/right, not at all vertically
    expect(clampCrop(400, 100, F, { scale: 2, dx: 999, dy: -50 })).toEqual({ scale: 2, dx: 300, dy: 0 });
    expect(clampCrop(400, 100, F, { scale: 2, dx: -999, dy: 0 })).toEqual({ scale: 2, dx: -300, dy: 0 });
  });

  it('a fitted image cannot be dragged out of the frame', () => {
    // displayed 200×50: no horizontal room, 75px of vertical room each way
    expect(clampCrop(400, 100, F, { scale: 0.5, dx: 40, dy: 500 })).toEqual({ scale: 0.5, dx: 0, dy: 75 });
  });

  it('clamps the scale to the zoom limits', () => {
    expect(clampCrop(400, 100, F, { scale: 0.1, dx: 0, dy: 0 }).scale).toBe(0.5);
    expect(clampCrop(400, 100, F, { scale: 50, dx: 0, dy: 0 }).scale).toBe(8);
  });

  it('zooms about the frame centre and stays within limits', () => {
    // at scale 2 offset 100 → at scale 4 the same point is 200 from centre
    expect(zoomCrop(400, 100, F, { scale: 2, dx: 100, dy: 0 }, 4)).toEqual({ scale: 4, dx: 200, dy: 0 });
    // zooming out to fit pulls an off-centre image back inside the frame
    expect(zoomCrop(400, 100, F, { scale: 2, dx: 300, dy: 0 }, 0.5)).toEqual({ scale: 0.5, dx: 0, dy: 0 });
  });

  it('maps the frame onto the saved image', () => {
    // filled and centred: 800×200 displayed in a 200 frame → at 512 it is 2048×512 starting at -768
    expect(cropDrawRect(400, 100, F, { scale: 2, dx: 0, dy: 0 }, 512)).toEqual({ x: -768, y: 0, width: 2048, height: 512 });
    // fitted: 200×50 centred → 512×128 at y 192
    expect(cropDrawRect(400, 100, F, { scale: 0.5, dx: 0, dy: 0 }, 512)).toEqual({ x: 0, y: 192, width: 512, height: 128 });
  });
});
