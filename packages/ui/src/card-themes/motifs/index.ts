import type { FC } from 'react';
import { BARBERSHOP_MOTIFS } from './barbershop.js';
import { COFFEE_MOTIFS } from './coffee.js';
import { SALON_MOTIFS } from './salon.js';
import { NAILS_MOTIFS } from './nails.js';
import { SPA_MOTIFS } from './spa.js';
import { MASSAGE_MOTIFS } from './massage.js';
import { CARWASH_MOTIFS } from './carwash.js';
import { FITNESS_MOTIFS } from './fitness.js';
import type { MotifId, ResolvedCardTheme } from '../specs.js';

/** Props every motif slot receives; art must derive its colours from `theme` and render no text. */
export interface MotifProps {
  theme: ResolvedCardTheme;
  compact: boolean;
}

/**
 * Trade artwork for a theme (ADR 0021). A layout renders `header` instead of its default header art,
 * `band` instead of its divider fill, and `surface` over its surface texture.
 */
export interface Motif {
  header?: FC<MotifProps>;
  band?: FC<MotifProps>;
  surface?: FC<MotifProps>;
}

/** Registry of motif packs, merged per category as packs are added. */
export const MOTIFS: Readonly<Record<MotifId, Motif>> = {
  ...BARBERSHOP_MOTIFS,
  ...COFFEE_MOTIFS,
  ...SALON_MOTIFS,
  ...NAILS_MOTIFS,
  ...SPA_MOTIFS,
  ...MASSAGE_MOTIFS,
  ...CARWASH_MOTIFS,
  ...FITNESS_MOTIFS,
};

export const motifOf = (theme: ResolvedCardTheme): Motif | undefined => (theme.motif === 'none' ? undefined : MOTIFS[theme.motif]);
