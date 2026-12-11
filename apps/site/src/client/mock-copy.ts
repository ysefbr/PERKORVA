/**
 * Texts of the sample loyalty card (static HTML card, colour cards and the 3D hero): the progress label and
 * the "next reward" line must agree with the number of stamps shown, in every locale's plural rules.
 */
export type NextForms = { one: string; two: string; few: string; other: string };

/** Replaces every `{n}` in a template with the number. */
export function fillCount(template: string, n: number): string {
  return template.replaceAll('{n}', String(n));
}

/** The "N more visits to: …" line for `remaining` visits; a plural category the copy lacks uses `other`. */
export function nextLine(forms: NextForms, locale: string, remaining: number): string {
  const key = new Intl.PluralRules(locale).select(remaining);
  const form = key in forms ? forms[key as keyof NextForms] : forms.other;
  return fillCount(form, remaining);
}
