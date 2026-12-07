/** Deterministic geometry helpers shared by layouts, stamps and motif packs. */

export function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function starPoints(cx: number, cy: number, outer: number, inner: number, points: number): string {
  return Array.from({ length: points * 2 }, (_, k) => {
    const a = (Math.PI * k) / points - Math.PI / 2;
    const r = k % 2 === 0 ? outer : inner;
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
}

/** A hand-inked circle: radius wobbles a little, differently for every stamp. */
export function roughCircle(seed: number, r = 9.4): string {
  const n = 20;
  const pts = Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n;
    const rad = r + (rand(seed * 31 + k) - 0.5) * 1.3;
    return `${(12 + rad * Math.cos(a)).toFixed(2)} ${(12 + rad * Math.sin(a)).toFixed(2)}`;
  });
  return `M${pts.join(' L')}Z`;
}

export const PEBBLES = [
  'M12 2.8c5.2 0 9.4 3.6 9.2 8.6-.2 5.4-4.6 9.8-9.6 9.8S2.6 17 2.8 12C3 6.8 6.8 2.8 12 2.8Z',
  'M10.6 2.6c5.6-.8 10.8 3 10.6 8.6-.2 4.8-3.4 9.8-9 10.2-5 .4-9.4-3-9.6-8.2-.2-5 3-9.8 8-10.6Z',
  'M12.8 3c4.6.4 8.4 4.6 8 9.4-.4 5-5.2 9-10.2 8.6C5.8 20.6 2.6 16.4 3 11.8 3.4 6.4 7.8 2.6 12.8 3Z',
];
