import type { SVGProps } from 'react';

/**
 * Geometric ribbon "P" monogram from the Perkorva brand identity.
 * Uses `currentColor` so it adapts cleanly to light (#0B0C10) and dark (#F5F5F5 / #00F5D4) surfaces.
 */
export function PerkorvaMark({ className = 'size-7', ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={className} {...props}>
      <path
        d="M22 10h19c10.5 0 18 7.2 18 17s-7.5 17-18 17H28.5c-4.2 0-7.5 2.7-8.7 6.5L17 58H9v-9.5c0-8.6 6.7-15.5 15.5-15.5H40c5.5 0 9.5-3.4 9.5-8S45.5 17 40 17H29v11.5h-9V10z"
        fill="currentColor"
      />
      <path
        d="M20 34.5c-6.2 2.2-11 8-11 15V58h8.5c5.8 0 10.5-4.7 10.5-10.5V43h-8v4.5c0 1.4-1.1 2.5-2.5 2.5H16v-.5c0-3.5 2.2-6.6 5.5-7.8l-1.5-7.2z"
        fill="currentColor"
        opacity="0.88"
      />
    </svg>
  );
}

/** Full horizontal Perkorva lockup (monogram + wordmark). */
export function PerkorvaLogo({
  className = '',
  markClassName = 'size-7',
  wordmark = 'Perkorva',
  accentDot = false,
}: {
  className?: string;
  markClassName?: string;
  wordmark?: string;
  accentDot?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <PerkorvaMark className={markClassName} />
      <span className="text-lg font-bold tracking-tight">
        {wordmark}
        {accentDot ? <span className="ms-0.5 inline-block size-1.5 rounded-full bg-accent-cyan align-baseline" aria-hidden="true" /> : null}
      </span>
    </span>
  );
}
