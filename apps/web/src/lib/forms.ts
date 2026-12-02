import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import type { TFunction } from 'i18next';
import { ApiError } from './api.js';

/** Localized message for an API error code; requestId appended for support (plan §20 "Errors"). */
export function errorMessage(t: TFunction, err: unknown): string {
  if (!(err instanceof ApiError)) return t('errors.generic');
  const msg = t(`errors.${err.code}`, { defaultValue: t('errors.generic'), ...err.body });
  return err.body.requestId ? `${msg} (${t('errors.reference')}: ${err.body.requestId})` : msg;
}

/** Maps 400 VALIDATION_FAILED {errors[{path}]} onto form fields; returns true when something was mapped. */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>, t: TFunction, prefix = ''): boolean {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_FAILED' || !err.body.errors?.length) return false;
  for (const e of err.body.errors) {
    const path = prefix && e.path.startsWith(prefix) ? e.path.slice(prefix.length) : e.path;
    setError(path as Path<T>, { type: 'server', message: t(`validation.${e.code}`, { defaultValue: t('validation.invalid') }) });
  }
  return true;
}

/** "Salon Chez Ali" → "salon-chez-ali" (ASCII; Arabic names need a typed slug). */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}
