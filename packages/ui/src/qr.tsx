import { create } from 'qrcode';
import { useMemo } from 'react';

/**
 * QR code as inline SVG (plan §2 stack: `qrcode`, SVG). The matrix is drawn as one path, so no
 * generated markup is injected into the page. Four modules of quiet zone; black on white in both
 * themes because scanners need the contrast. Imported from `@lp/ui/qr` (not the index) so the
 * encoder stays out of the initial bundle.
 */
export function QRCode({ value, label, className = '' }: { value: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = create(value, { errorCorrectionLevel: 'M' });
    const quiet = 4;
    let d = '';
    for (let row = 0; row < modules.size; row++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(row, col)) d += `M${col + quiet} ${row + quiet}h1v1h-1z`;
      }
    }
    return { size: modules.size + quiet * 2, path: d };
  }, [value]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={`bg-white ${className}`}>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
