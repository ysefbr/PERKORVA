import { zodResolver } from '@hookform/resolvers/zod';
import { CARD_THEMES, contrastRatio, MIN_CONTRAST } from '@lp/contracts';
import { Alert, Button, Card, CategoryIcon, Checkbox, Field, Input, Select } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useForm, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { QRCode } from '@lp/ui/qr';
import { z } from 'zod';
import { api } from '../../lib/api.js';
import { applyServerErrors, errorMessage } from '../../lib/forms.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { useInvalidateTenant } from '../../lib/queries.js';

/** One PATCH /t/{slug} per section (B-17 "Save per section"). */
function useSectionSave<T extends FieldValues>(form: UseFormReturn<T>, toBody: (v: T) => Record<string, unknown>, prefix = '') {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  return useMutation({
    mutationFn: (v: T) => api(`/t/${d.tenant.slug}`, { method: 'PATCH', body: toBody(v) }),
    onSuccess: async (_r, v) => {
      await invalidate();
      form.reset(v);
    },
    onError: (e) => applyServerErrors(e, form.setError, t, prefix),
  });
}

function Section({ title, children, status }: { title: string; children: ReactNode; status?: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {status}
      {children}
    </Card>
  );
}

function SaveStatus({ m }: { m: { isError: boolean; isSuccess: boolean; error: unknown } }) {
  const { t } = useTranslation();
  if (m.isError) return <Alert tone="danger">{errorMessage(t, m.error)}</Alert>;
  if (m.isSuccess) return <Alert tone="success">{t('common.saved')}</Alert>;
  return null;
}

const ProfileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  legalName: z.string().trim().max(160),
  taxIdentifier: z.string().trim().max(40),
  contactEmail: z.union([z.literal(''), z.email()]),
  phone: z.string().trim().max(32),
  websiteUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ })]),
  line1: z.string().trim().max(120),
  city: z.string().trim().max(80),
  locale: z.enum(['fr', 'ar', 'en']),
});
type Profile = z.infer<typeof ProfileSchema>;

function ProfileSection() {
  const { t } = useTranslation();
  const { tenant } = useTenantDetails();
  const form = useForm<Profile>({
    resolver: zodResolver(ProfileSchema),
    defaultValues: {
      name: tenant.name,
      legalName: tenant.legalName ?? '',
      taxIdentifier: tenant.taxIdentifier ?? '',
      contactEmail: tenant.contactEmail ?? '',
      phone: tenant.phone ?? '',
      websiteUrl: tenant.websiteUrl ?? '',
      line1: tenant.address?.line1 ?? '',
      city: tenant.address?.city ?? '',
      locale: tenant.locale,
    },
  });
  const save = useSectionSave(form, (v) => ({
    name: v.name,
    legalName: v.legalName || null,
    taxIdentifier: v.taxIdentifier || null,
    contactEmail: v.contactEmail || null,
    phone: v.phone || null,
    websiteUrl: v.websiteUrl || null,
    address: v.city ? { city: v.city, ...(v.line1 ? { line1: v.line1 } : {}) } : null,
    locale: v.locale,
  }));
  const { errors } = form.formState;
  const text = (name: keyof Profile, label: string, extra: Record<string, unknown> = {}) => (
    <Field id={`p-${name}`} label={label} error={errors[name] && (errors[name]?.message || t('validation.invalid'))}>
      <Input id={`p-${name}`} invalid={!!errors[name]} {...extra} {...form.register(name)} />
    </Field>
  );
  return (
    <Section title={t('settings.profile')} status={<SaveStatus m={save} />}>
      <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        {text('name', t('fields.businessName'))}
        {text('legalName', t('fields.legalName'))}
        {text('taxIdentifier', t('fields.taxIdentifier'), { dir: 'ltr' })}
        {text('contactEmail', t('fields.contactEmail'), { type: 'email', dir: 'ltr' })}
        {text('phone', t('fields.phone'), { type: 'tel', dir: 'ltr' })}
        {text('websiteUrl', t('fields.website'), { type: 'url', dir: 'ltr' })}
        {text('line1', t('fields.addressLine1'))}
        {text('city', t('fields.city'))}
        <Field id="p-locale" label={t('fields.businessLanguage')}>
          <Select id="p-locale" {...form.register('locale')}>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending || !form.formState.isDirty}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Section>
  );
}

type Colors = { themeId?: string; primaryColor: string; foregroundColor: string; labelColor?: string };

/** Branding (logo + colours with live contrast check and card preview). Locked without `custom_branding`. */
function BrandingSection() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const entitled = d.entitlements.values.custom_branding === true;
  const form = useForm<Colors>({
    defaultValues: {
      ...(d.tenant.branding.themeId ? { themeId: d.tenant.branding.themeId } : {}),
      primaryColor: d.tenant.branding.primaryColor ?? '#0B0C10',
      foregroundColor: d.tenant.branding.foregroundColor ?? '#F5F5F5',
      labelColor: d.tenant.branding.labelColor ?? '#00F5D4',
    },
  });
  const save = useSectionSave(
    form,
    (v) => ({
      branding: {
        ...(v.themeId ? { themeId: v.themeId } : {}),
        primaryColor: v.primaryColor,
        foregroundColor: v.foregroundColor,
        ...(v.labelColor ? { labelColor: v.labelColor } : {}),
      },
    }),
    'branding.',
  );
  const [logoError, setLogoError] = useState<string | null>(null);
  const uploadLogo = useMutation({
    mutationFn: (dataBase64: string) => api<{ logoUrl: string }>(`/t/${d.tenant.slug}/logo`, { method: 'PUT', body: { dataBase64 } }),
    onSuccess: async () => {
      setLogoError(null);
      await invalidate();
    },
    onError: (e) => setLogoError(errorMessage(t, e)),
  });
  const removeLogo = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/logo`, { method: 'DELETE' }),
    onSuccess: async () => {
      setLogoError(null);
      await invalidate();
    },
    onError: (e) => setLogoError(errorMessage(t, e)),
  });

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setLogoError(t('settings.logoInvalidType'));
      return;
    }
    if (file.size > 512 * 1024) {
      setLogoError(t('settings.logoTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const b64 = res.split(',')[1];
      if (b64) uploadLogo.mutate(b64);
    };
    reader.readAsDataURL(file);
  };

  const { themeId, primaryColor, foregroundColor, labelColor } = form.watch();
  const ratio = contrastRatio(primaryColor, foregroundColor);
  const labelRatio = labelColor ? contrastRatio(primaryColor, labelColor) : MIN_CONTRAST;
  const readable = ratio >= MIN_CONTRAST && labelRatio >= MIN_CONTRAST;
  const logoUrl = d.tenant.branding.logoUrl ?? null;

  const applyTheme = (theme: (typeof CARD_THEMES)[number]) => {
    form.setValue('themeId', theme.id, { shouldDirty: true });
    form.setValue('primaryColor', theme.primaryColor, { shouldDirty: true });
    form.setValue('foregroundColor', theme.foregroundColor, { shouldDirty: true });
    form.setValue('labelColor', theme.labelColor, { shouldDirty: true });
  };
  return (
    <Section title={t('settings.branding')} status={<SaveStatus m={save} />}>
      {!entitled ? <Alert tone="info">{t('settings.brandingLocked')}</Alert> : null}
      <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-4 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt={d.tenant.name} className="size-14 rounded-xl border border-charcoal/10 bg-white object-cover dark:border-white/10" />
            ) : (
              <div className="flex size-14 items-center justify-center rounded-xl bg-charcoal text-accent-cyan">
                <CategoryIcon iconKey={d.category.iconKey} className="size-7" />
              </div>
            )}
            <div>
              <p className="text-sm font-medium">{t('settings.logo')}</p>
              <p className="text-xs text-neutral-500">{t('settings.logoHint')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`inline-flex min-h-12 cursor-pointer items-center rounded-xl bg-brand-600 px-4 text-sm font-medium text-white transition hover:bg-brand-700 ${!entitled || uploadLogo.isPending ? 'pointer-events-none opacity-50' : ''}`}>
              {t('settings.logoUpload')}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={!entitled || uploadLogo.isPending} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {logoUrl ? (
              <Button variant="secondary" disabled={!entitled || removeLogo.isPending} onClick={() => removeLogo.mutate()}>
                {t('settings.logoRemove')}
              </Button>
            ) : null}
          </div>
        </div>
        {logoError ? <Alert tone="danger">{logoError}</Alert> : null}
      </div>
      <form className="flex flex-col gap-5" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t('settings.themes')}</p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {CARD_THEMES.map((theme) => {
              const selected = themeId === theme.id || (primaryColor.toUpperCase() === theme.primaryColor && foregroundColor.toUpperCase() === theme.foregroundColor);
              return (
                <button
                  key={theme.id}
                  type="button"
                  disabled={!entitled}
                  onClick={() => applyTheme(theme)}
                  aria-pressed={selected}
                  className={`flex cursor-pointer flex-col gap-2 rounded-2xl p-3.5 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    selected ? 'ring-2 ring-brand-600 ring-offset-2 dark:ring-accent-cyan dark:ring-offset-charcoal' : 'ring-1 ring-charcoal/10 hover:ring-brand-500 dark:ring-white/10'
                  }`}
                  style={{ backgroundColor: theme.primaryColor, color: theme.foregroundColor }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold tracking-wide">{theme.name}</span>
                    <span className="size-3 rounded-full" style={{ backgroundColor: theme.labelColor }} aria-hidden="true" />
                  </div>
                  <div className="flex gap-1" aria-hidden="true">
                    {[0, 1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: i < 3 ? theme.labelColor : 'currentColor', opacity: i < 3 ? 1 : 0.25 }}
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap gap-6">
          <Field id="c-primary" label={t('settings.primaryColor')}>
            <input id="c-primary" type="color" className="h-12 w-20 cursor-pointer rounded-lg" disabled={!entitled} {...form.register('primaryColor', { onChange: () => form.setValue('themeId', undefined) })} />
          </Field>
          <Field id="c-fg" label={t('settings.textColor')}>
            <input id="c-fg" type="color" className="h-12 w-20 cursor-pointer rounded-lg" disabled={!entitled} {...form.register('foregroundColor', { onChange: () => form.setValue('themeId', undefined) })} />
          </Field>
          <Field id="c-label" label={t('settings.accentColor')}>
            <input id="c-label" type="color" className="h-12 w-20 cursor-pointer rounded-lg" disabled={!entitled} {...form.register('labelColor', { onChange: () => form.setValue('themeId', undefined) })} />
          </Field>
        </div>
        <div
          aria-label={t('settings.preview')}
          className="relative max-w-sm overflow-hidden rounded-2xl p-5 shadow-md"
          style={{ backgroundColor: primaryColor, color: foregroundColor }}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1" style={{ backgroundColor: labelColor ?? foregroundColor }} aria-hidden="true" />
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="size-11 shrink-0 rounded-xl bg-white/10 object-cover" />
            ) : (
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/10" style={{ color: labelColor ?? foregroundColor }}>
                <CategoryIcon iconKey={d.category.iconKey} className="size-6" />
              </div>
            )}
            <div>
              <p className="text-xs font-medium uppercase tracking-wider" style={{ color: labelColor ?? foregroundColor }}>
                {d.category.name}
              </p>
              <p className="text-xl font-bold tracking-tight">{d.tenant.name}</p>
            </div>
          </div>
          <p className="mt-6 text-sm opacity-90">{d.tenant.name} · {t('settings.previewProgress', { unit: d.category.unitLabel.plural })}</p>
        </div>
        <p className={`text-sm ${readable ? 'text-success-600' : 'text-danger-600'}`}>
          {t(readable ? 'settings.contrastOk' : 'settings.contrastLow', { ratio: ratio.toFixed(1), min: MIN_CONTRAST })}
        </p>
        <div>
          <Button type="submit" disabled={!entitled || !readable || save.isPending || !form.formState.isDirty}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Section>
  );
}

type CardDisplay = { showPhone: boolean; showAddress: boolean; showOpeningHours: boolean; selfSignupEnabled: boolean; staffVoidWindowMinutes: number };

function CardAndRulesSection() {
  const { t } = useTranslation();
  const { settings } = useTenantDetails();
  const form = useForm<CardDisplay>({ defaultValues: { ...settings.cardDisplay, selfSignupEnabled: settings.selfSignupEnabled, staffVoidWindowMinutes: settings.staffVoidWindowMinutes } });
  const save = useSectionSave(form, (v) => ({
    settings: {
      cardDisplay: { showPhone: v.showPhone, showAddress: v.showAddress, showOpeningHours: v.showOpeningHours },
      selfSignupEnabled: v.selfSignupEnabled,
      staffVoidWindowMinutes: Number(v.staffVoidWindowMinutes),
    },
  }));
  return (
    <Section title={t('settings.cardAndRules')} status={<SaveStatus m={save} />}>
      <form className="flex flex-col gap-2" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <Checkbox label={t('settings.showPhone')} {...form.register('showPhone')} />
        <Checkbox label={t('settings.showAddress')} {...form.register('showAddress')} />
        <Checkbox label={t('settings.showOpeningHours')} {...form.register('showOpeningHours')} />
        <Checkbox label={t('settings.selfSignup')} {...form.register('selfSignupEnabled')} />
        <Field id="void" label={t('settings.voidWindow')} hint={t('settings.voidWindowHint')}>
          <Input id="void" type="number" min={0} max={60} className="max-w-32" {...form.register('staffVoidWindowMinutes', { valueAsNumber: true, min: 0, max: 60 })} />
        </Field>
        <div className="mt-2">
          <Button type="submit" disabled={save.isPending || !form.formState.isDirty}>
            {t('common.save')}
          </Button>
        </div>
      </form>
      {settings.selfSignupEnabled ? <JoinPoster /> : null}
    </Section>
  );
}

type NotificationForm = { rewardUnlocked: boolean; rewardExpiring: boolean };

/**
 * B-17 Notifications (§16, entitlement `notifications`): automatic customer emails. Customers receive
 * them only if they agreed (card or counter); SMS and WhatsApp come later (DEC-09). Owners get a weekly
 * email when visits wait for review.
 */
function NotificationsSection() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const n = d.settings.notifications;
  const entitled = d.entitlements.values.notifications === true;
  const form = useForm<NotificationForm>({ defaultValues: { rewardUnlocked: n.rewardUnlocked.email, rewardExpiring: n.rewardExpiring.email } });
  const save = useSectionSave(form, (v) => ({
    settings: {
      notifications: {
        rewardUnlocked: { ...n.rewardUnlocked, email: v.rewardUnlocked },
        rewardExpiring: { ...n.rewardExpiring, email: v.rewardExpiring },
      },
    },
  }));
  return (
    <Section title={t('settings.notifications.title')} status={<SaveStatus m={save} />}>
      {!entitled ? <Alert tone="info">{t('settings.notifications.locked')}</Alert> : null}
      <form className="flex flex-col gap-2" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <Checkbox label={t('settings.notifications.rewardUnlocked')} disabled={!entitled} {...form.register('rewardUnlocked')} />
        <Checkbox label={t('settings.notifications.rewardExpiring')} disabled={!entitled} {...form.register('rewardExpiring')} />
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('settings.notifications.consent')}</p>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('settings.notifications.channels')}</p>
        {entitled ? <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('settings.notifications.digest')}</p> : null}
        <div className="mt-2">
          <Button type="submit" disabled={!entitled || save.isPending || !form.formState.isDirty}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** B-17 "Join" poster: the self sign-up QR (C-08) to print and display at the counter. */
const CARD_APP_URL = (import.meta.env.VITE_CARD_APP_URL as string | undefined) ?? 'http://localhost:5175';
function JoinPoster() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const url = `${CARD_APP_URL.replace(/\/$/, '')}/j/${d.tenant.slug}`;
  return (
    <div className="mt-4 flex flex-col items-center gap-2 rounded-xl border border-neutral-200 p-4 text-center print:border-0 dark:border-neutral-700">
      <p className="text-lg font-semibold">{t('settings.joinPoster.title', { business: d.tenant.name })}</p>
      <QRCode value={url} label={t('settings.joinPoster.qr')} className="w-48" />
      <p className="text-sm" dir="ltr">
        {url}
      </p>
      <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
        {t('settings.joinPoster.print')}
      </Button>
    </div>
  );
}

/** B-17 Business settings: profile, business category, branding, customer card, staff rules, notifications. */
export function Settings() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  if (!d.membership.permissions.includes('tenant:update')) return <Alert tone="danger">{t('errors.FORBIDDEN')}</Alert>;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t('settings.title')}</h1>
      <ProfileSection />
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CategoryIcon iconKey={d.category.iconKey} className="size-7 text-brand-600" />
          <div>
            <h2 className="font-semibold">{t('categoryChange.title')}</h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">{d.category.name}</p>
          </div>
        </div>
        {d.membership.permissions.includes('tenant:category') ? (
          <Link to={`/t/${d.tenant.slug}/settings/category`} className="inline-flex min-h-12 items-center rounded-lg px-4 font-medium ring-1 ring-current/20">
            {t('categoryChange.open')}
          </Link>
        ) : null}
      </Card>
      <BrandingSection />
      <CardAndRulesSection />
      <NotificationsSection />
    </div>
  );
}
