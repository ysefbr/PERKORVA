import type { ReactNode } from 'react';
import { bodyStyle, CardDivider, CardFrame, CardIdentity, CHALK, headerStyle, HeaderArt, LAYOUTS, layoutOf, MemberCode, QrDock, SERIF, cardBodyColors } from './layouts.js';
import { StampIcon, TallyGroups, ThemedProgress } from './stamps.js';
import { resolveCardTheme, type CardThemeColors, type CardThemePreset, type StampShape } from './specs.js';


/** Header banner only: theme surface, artwork, logo/icon and title treatment. */
export function ThemedCardHeader({
  name,
  iconKey,
  colors,
  categoryName,
  logoUrl,
  badge,
}: {
  name: string;
  iconKey: string;
  colors: CardThemeColors | null;
  categoryName?: string | null | undefined;
  logoUrl?: string | null | undefined;
  badge?: string | null | undefined;
}) {
  const theme = resolveCardTheme(colors);
  return (
    <CardFrame theme={theme}>
      <div className="relative p-4 sm:p-5" style={headerStyle(theme)}>
        <HeaderArt theme={theme} />
        <CardIdentity theme={theme} name={name} categoryName={categoryName} iconKey={iconKey} logoUrl={logoUrl} badge={badge} />
      </div>
    </CardFrame>
  );
}

/**
 * Full themed loyalty card: header, the theme's divider, QR, member code and stamps.
 * Shared 1:1 between the customer card (CardHome) and the Settings preview.
 */
export function LoyaltyCardShell({
  businessName,
  categoryName,
  iconKey,
  logoUrl,
  colors,
  greeting,
  memberCodeLabel,
  memberCode,
  qrSlot,
  progress,
  remainingText,
  statusSlot,
}: {
  businessName: string;
  categoryName?: string | null | undefined;
  iconKey: string;
  logoUrl?: string | null | undefined;
  colors: CardThemeColors | null;
  greeting?: string | null | undefined;
  memberCodeLabel: string;
  memberCode: string;
  qrSlot?: ReactNode | undefined;
  progress?: { earned: number; required: number; label: string } | null | undefined;
  remainingText?: string | null | undefined;
  statusSlot?: ReactNode | undefined;
}) {
  const theme = resolveCardTheme(colors);
  const id = layoutOf(theme);
  const body = cardBodyColors(theme);
  const centered = LAYOUTS[id].align === 'center';

  return (
    <CardFrame theme={theme}>
      <div className={`relative p-4 sm:p-5 ${id === 'deco-arch' ? 'pt-6 sm:pt-7' : ''}`} style={headerStyle(theme)}>
        <HeaderArt theme={theme} />
        <CardIdentity theme={theme} name={businessName} categoryName={categoryName} iconKey={iconKey} logoUrl={logoUrl} />
      </div>

      <CardDivider theme={theme} body={body} />

      <div className={`relative z-10 flex flex-col gap-3.5 p-4 sm:gap-4 sm:p-5 ${centered ? 'text-center' : ''}`} style={bodyStyle(theme)}>
        {greeting ? <p className={`text-base font-medium ${id === 'chalkboard' ? `${CHALK} text-lg` : id === 'deco-arch' ? SERIF : ''}`}>{greeting}</p> : null}
        {statusSlot}
        {qrSlot ? (
          <QrDock theme={theme} body={body}>
            {qrSlot}
          </QrDock>
        ) : null}

        <MemberCode theme={theme} body={body} label={memberCodeLabel} code={memberCode} />

        {progress ? (
          <div className={`flex flex-col gap-2 pt-4 text-start ${id === 'receipt' ? 'border-t-2 border-dashed border-current/30' : 'border-t border-current/15'}`}>
            <ThemedProgress earned={progress.earned} required={progress.required} label={progress.label} theme={{ ...theme, labelColor: body.accent }} />
            {remainingText ? (
              <p className="text-sm font-semibold" style={{ color: body.accent }}>
                {remainingText}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </CardFrame>
  );
}

/** Miniature of the real card structure, for the theme picker in Settings. */
export function ThemePreviewThumb({
  theme,
  selected,
  disabled,
  onClick,
  displayName,
  displayTagline,
  currentLabel,
}: {
  theme: CardThemePreset;
  selected: boolean;
  disabled?: boolean | undefined;
  onClick: () => void;
  displayName?: string | undefined;
  displayTagline?: string | undefined;
  /** Shown on the business's saved theme (e.g. "Current"), whichever category is being browsed. */
  currentLabel?: string | undefined;
}) {
  // Resolve by id: several presets may share a palette, and colour matching would pick the first.
  const resolved = resolveCardTheme({ themeId: theme.id, primaryColor: theme.primaryColor, foregroundColor: theme.foregroundColor, labelColor: theme.labelColor });
  const look = LAYOUTS[theme.layout];
  const body = cardBodyColors(resolved);
  const centered = look.align === 'center';

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`group relative flex cursor-pointer flex-col rounded-2xl p-2 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${
        selected ? 'bg-brand-50 ring-2 ring-brand-600 dark:bg-white/5 dark:ring-accent-cyan' : 'ring-1 ring-transparent hover:ring-charcoal/15 dark:hover:ring-white/15'
      }`}
    >
      <CardFrame theme={resolved} compact>
        <div className={`relative px-3 pb-2.5 pt-3 ${centered ? 'text-center' : ''} ${look.identity === 'pe-24' ? 'pe-14' : look.identity === 'pe-20' ? 'pe-12' : ''}`} style={headerStyle(resolved)}>
          <HeaderArt theme={resolved} compact />
          <p className={`relative z-10 truncate text-sm font-bold leading-tight ${look.title.replace(/text-(xl|2xl|lg)/g, '')}`} style={look.titleStyle?.(resolved)}>
            {displayName ?? theme.name}
          </p>
        </div>
        <CardDivider theme={resolved} body={body} compact />
        <div className={`relative z-10 flex items-center gap-1 px-3 pb-3 pt-2.5 ${centered ? 'justify-center' : ''}`} style={bodyStyle(resolved)}>
          {theme.stampShape === 'tally' ? (
            <TallyGroups earned={3} required={5} accent={body.accent} />
          ) : (
            [0, 1, 2, 3, 4].map((i) => <StampIcon key={i} shape={theme.stampShape as Exclude<StampShape, 'tally'>} filled={i < 3} index={i} accent={body.accent} sizeClass="size-4" />)
          )}
        </div>
      </CardFrame>
      <span className="mt-2 flex min-w-0 items-center gap-1.5 px-1 text-xs text-neutral-600 dark:text-neutral-300">
        <span className="truncate">{displayTagline ?? theme.tagline}</span>
        {currentLabel ? <span className="shrink-0 rounded-full bg-brand-600 px-1.5 py-px text-[10px] font-semibold text-white dark:bg-accent-cyan dark:text-charcoal">{currentLabel}</span> : null}
      </span>
    </button>
  );
}
