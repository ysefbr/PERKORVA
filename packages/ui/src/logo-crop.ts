/**
 * Geometry for the logo adjust step: an image of natural size w×h shown in a square frame of `frame`
 * px. `scale` is display px per image px; dx/dy move the image centre away from the frame centre
 * (frame px). The frame is what gets saved.
 */
export interface CropState {
  scale: number;
  dx: number;
  dy: number;
}

/** Smallest scale at which the image covers the whole frame. */
export const coverScale = (w: number, h: number, frame: number) => Math.max(frame / w, frame / h);
/** Largest scale at which the whole image fits inside the frame. */
export const containScale = (w: number, h: number, frame: number) => Math.min(frame / w, frame / h);

/** Zoom runs from "whole logo visible" to four times "frame filled". */
export const zoomLimits = (w: number, h: number, frame: number) => ({ min: containScale(w, h, frame), max: 4 * coverScale(w, h, frame) });

export const initialCrop = (w: number, h: number, frame: number): CropState => ({ scale: coverScale(w, h, frame), dx: 0, dy: 0 });
export const fitCrop = (w: number, h: number, frame: number): CropState => ({ scale: containScale(w, h, frame), dx: 0, dy: 0 });

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)) + 0; // + 0 turns -0 into 0

/**
 * Keeps the scale within the zoom limits and the offsets within reach: an image larger than the frame
 * may slide until its edge meets the frame edge (no gap); a smaller one may slide until it touches it.
 */
export function clampCrop(w: number, h: number, frame: number, s: CropState): CropState {
  const { min, max } = zoomLimits(w, h, frame);
  const scale = clamp(s.scale, min, max);
  const roomX = Math.abs(w * scale - frame) / 2;
  const roomY = Math.abs(h * scale - frame) / 2;
  return { scale, dx: clamp(s.dx, -roomX, roomX), dy: clamp(s.dy, -roomY, roomY) };
}

/** Zooms about the frame centre: the point under the centre stays there, then the result is clamped. */
export function zoomCrop(w: number, h: number, frame: number, s: CropState, scale: number): CropState {
  const k = scale / s.scale;
  return clampCrop(w, h, frame, { scale, dx: s.dx * k, dy: s.dy * k });
}

/** Where to draw the image on an `out`×`out` canvas so it matches the frame. */
export function cropDrawRect(w: number, h: number, frame: number, s: CropState, out: number) {
  const k = out / frame;
  const width = w * s.scale;
  const height = h * s.scale;
  return {
    x: (frame / 2 + s.dx - width / 2) * k + 0,
    y: (frame / 2 + s.dy - height / 2) * k + 0,
    width: width * k,
    height: height * k,
  };
}
