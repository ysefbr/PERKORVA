import { ar } from './ar.js';
import { en } from './en.js';
import { fr } from './fr.js';
import { Content, type Locale } from './schema.js';

/** Copy per locale, validated against the schema when loaded (the build fails on a missing or empty key). */
export const CONTENT: Record<Locale, Content> = { fr: Content.parse(fr), ar: Content.parse(ar), en: Content.parse(en) };

/** `{name}` placeholders. */
export const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined ? m : String(vars[k])));
