/**
 * `ProgressDisplay` (plan §21.3): progress toward the next reward — dots up to 20 points, a bar
 * above. Threshold wording only (§11.17): the caller passes "3 of 8 washes", never a balance.
 */
export function ProgressDisplay({ earned, required, label, className = '' }: { earned: number; required: number; label: string; className?: string }) {
  const pct = required > 0 ? Math.min(100, Math.round((earned / required) * 100)) : 0;
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {required <= 20 ? (
        <div className="flex flex-wrap gap-1.5" aria-hidden="true">
          {Array.from({ length: required }, (_, i) => (
            <span
              key={i}
              className={`size-4 rounded-full border-2 transition ${
                i < earned
                  ? 'border-brand-600 bg-brand-600 dark:border-accent-cyan dark:bg-accent-cyan'
                  : 'border-charcoal/20 dark:border-white/25'
              }`}
            />
          ))}
        </div>
      ) : (
        <div className="h-3 w-full overflow-hidden rounded-full bg-charcoal/10 dark:bg-white/10" aria-hidden="true">
          <div className="h-full rounded-full bg-brand-600 dark:bg-accent-cyan" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="text-sm" role="status">
        {label}
      </p>
    </div>
  );
}
