import { zodResolver } from '@hookform/resolvers/zod';
import { canonicalCardThemeId, CARD_THEMES, contrastRatio, DEFAULT_CARD_THEME_ID, MIN_CONTRAST, themesForCategory } from '@lp/contracts';
import { Alert, Button, Card, CategoryIcon, Checkbox, Field, Input, LoyaltyCardShell, Select, ThemePreviewThumb, ThemedCardHeader } from '@lp/ui';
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
import { useCategories, useInvalidateTenant } from '../../lib/queries.js';
import { LogoAdjustDialog } from './LogoAdjustDialog.js';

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

function Section({ id, title, children, status }: { id: string; title: string; children: ReactNode; status?: ReactNode }) {
  return (
    <Card id={id} className="flex scroll-mt-20 flex-col gap-4">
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
    <Section id="settings-profile" title={t('settings.profile')} status={<SaveStatus m={save} />}>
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
const DEFAULT_CARD_THEME = CARD_THEMES.find((t) => t.id === DEFAULT_CARD_THEME_ID) ?? CARD_THEMES[0]!;

/** Branding (logo + colours with live contrast check and card preview). Locked without `custom_branding`. */
function BrandingSection() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const entitled = d.entitlements.values.custom_branding === true;
  const [previewMode, setPreviewMode] = useState<'card' | 'header'>('card');
  const [previewFull, setPreviewFull] = useState(false);
  // Theme ids saved before the card-theme redesign (ADR 0020) open on their replacement theme.
  const savedThemeId = canonicalCardThemeId(d.tenant.branding.themeId);
  // Theme groups in picker order: own category, then General, then the rest (only groups that have themes).
  const orderedThemes = themesForCategory(d.category.code);
  const themeGroups = [...new Set(orderedThemes.map((x) => x.category))];
  const [themeGroup, setThemeGroup] = useState(themeGroups[0]);
  const categoryNames = useCategories().data?.items;
  const groupLabel = (code: string) => (code === 'general' ? t('settings.themeGroupGeneral') : (categoryNames?.find((c) => c.code === code)?.name ?? code));
  const form = useForm<Colors>({
    defaultValues: {
      ...(savedThemeId ? { themeId: savedThemeId } : !d.tenant.branding.primaryColor ? { themeId: DEFAULT_CARD_THEME.id } : {}),
      primaryColor: d.tenant.branding.primaryColor ?? DEFAULT_CARD_THEME.primaryColor,
      foregroundColor: d.tenant.branding.foregroundColor ?? DEFAULT_CARD_THEME.foregroundColor,
      labelColor: d.tenant.branding.labelColor ?? DEFAULT_CARD_THEME.labelColor,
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
  const [logoFile, setLogoFile] = useState<File | null>(null);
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
    // The adjust step shrinks the image to 512×512 before upload, so only absurd files are refused here.
    if (file.size > 10 * 1024 * 1024) {
      setLogoError(t('settings.logoTooLarge'));
      return;
    }
    setLogoFile(file);
  };

  const { themeId, primaryColor, foregroundColor, labelColor } = form.watch();
  const ratio = contrastRatio(primaryColor, foregroundColor);
  const labelRatio = labelColor ? contrastRatio(primaryColor, labelColor) : MIN_CONTRAST;
  const readable = ratio >= MIN_CONTRAST && labelRatio >= MIN_CONTRAST;
  const logoUrl = d.tenant.branding.logoUrl ?? null;
  const activePreset = themeId ? CARD_THEMES.find((x) => x.id === themeId) : undefined;
  const colorsCustomized =
    !!activePreset &&
    (primaryColor.toUpperCase() !== activePreset.primaryColor ||
      foregroundColor.toUpperCase() !== activePreset.foregroundColor ||
      (labelColor ?? '').toUpperCase() !== activePreset.labelColor);

  const applyTheme = (theme: (typeof CARD_THEMES)[number]) => {
    form.setValue('themeId', theme.id, { shouldDirty: true });
    form.setValue('primaryColor', theme.primaryColor, { shouldDirty: true });
    form.setValue('foregroundColor', theme.foregroundColor, { shouldDirty: true });
    form.setValue('labelColor', theme.labelColor, { shouldDirty: true });
  };
  return (
    <Section id="settings-branding" title={t('settings.branding')} status={<SaveStatus m={save} />}>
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
        {logoError && !logoFile ? <Alert tone="danger">{logoError}</Alert> : null}
      </div>
      {logoFile ? (
        <LogoAdjustDialog
          file={logoFile}
          cardColor={primaryColor}
          saving={uploadLogo.isPending}
          error={logoError}
          onSave={(b64) => uploadLogo.mutate(b64, { onSuccess: () => setLogoFile(null) })}
          onCancel={() => {
            setLogoFile(null);
            setLogoError(null);
          }}
          onUnreadable={() => {
            setLogoFile(null);
            setLogoError(t('settings.logoUnreadable'));
          }}
        />
      ) : null}
      <form className="flex flex-col gap-5" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t('settings.themes')}</p>
          {themeGroups.length > 1 ? (
            <div role="group" aria-label={t('settings.themes')} className="flex flex-wrap gap-2">
              {themeGroups.map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={themeGroup === g}
                  onClick={() => setThemeGroup(g)}
                  className={`min-h-9 shrink-0 cursor-pointer rounded-full border px-3.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
                    themeGroup === g
                      ? 'border-charcoal bg-charcoal text-white dark:border-white dark:bg-white dark:text-charcoal'
                      : 'border-charcoal/15 hover:border-charcoal/40 dark:border-white/15 dark:hover:border-white/40'
                  }`}
                >
                  {groupLabel(g)}
                </button>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {orderedThemes.filter((x) => x.category === themeGroup).map((theme) => {
              const selected = themeId === theme.id || (!themeId && primaryColor.toUpperCase() === theme.primaryColor && foregroundColor.toUpperCase() === theme.foregroundColor);
              return (
                <ThemePreviewThumb
                  key={theme.id}
                  theme={theme}
                  selected={selected}
                  disabled={!entitled}
                  displayName={t(`settings.themeNames.${theme.id}`, { defaultValue: theme.name })}
                  displayTagline={t(`settings.themeTaglines.${theme.id}`, { defaultValue: theme.tagline })}
                  currentLabel={theme.id === savedThemeId ? t('settings.themeCurrent') : undefined}
                  onClick={() => applyTheme(theme)}
                />
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-6">
          <Field id="c-primary" label={t('settings.primaryColor')}>
            <input id="c-primary" type="color" className="h-12 w-20 cursor-pointer rounded-lg" disabled={!entitled} {...form.register('primaryColor')} />
          </Field>
          <Field id="c-fg" label={t('settings.textColor')}>
            <input id="c-fg" type="color" className="h-12 w-20 cursor-pointer rounded-lg" disabled={!entitled} {...form.register('foregroundColor')} />
          </Field>
          <Field id="c-label" label={t('settings.accentColor')}>
            <input id="c-label" type="color" className="h-12 w-20 cursor-pointer rounded-lg" disabled={!entitled} {...form.register('labelColor')} />
          </Field>
          {colorsCustomized ? (
            <Button type="button" variant="secondary" disabled={!entitled} onClick={() => applyTheme(activePreset)}>
              {t('settings.resetThemeColors')}
            </Button>
          ) : null}
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex max-w-sm flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-charcoal/12 p-0.5 text-xs dark:border-white/15">
              <button
                type="button"
                className={`min-h-8 cursor-pointer rounded-lg px-2.5 font-medium transition ${previewMode === 'card' ? 'bg-brand-600 text-white' : 'text-neutral-600 dark:text-neutral-300'}`}
                onClick={() => setPreviewMode('card')}
              >
                {t('settings.previewCardMode')}
              </button>
              <button
                type="button"
                className={`min-h-8 cursor-pointer rounded-lg px-2.5 font-medium transition ${previewMode === 'header' ? 'bg-brand-600 text-white' : 'text-neutral-600 dark:text-neutral-300'}`}
                onClick={() => setPreviewMode('header')}
              >
                {t('settings.previewHeaderMode')}
              </button>
            </div>
            {previewMode === 'card' ? (
              <div className="inline-flex rounded-xl border border-charcoal/12 p-0.5 text-xs dark:border-white/15">
                <button
                  type="button"
                  className={`min-h-8 cursor-pointer rounded-lg px-2.5 font-medium transition ${!previewFull ? 'bg-charcoal text-white dark:bg-white dark:text-charcoal' : 'text-neutral-600 dark:text-neutral-300'}`}
                  onClick={() => setPreviewFull(false)}
                >
                  3 / 8
                </button>
                <button
                  type="button"
                  className={`min-h-8 cursor-pointer rounded-lg px-2.5 font-medium transition ${previewFull ? 'bg-charcoal text-white dark:bg-white dark:text-charcoal' : 'text-neutral-600 dark:text-neutral-300'}`}
                  onClick={() => setPreviewFull(true)}
                >
                  8 / 8
                </button>
              </div>
            ) : null}
          </div>
          <div aria-label={t('settings.preview')} className="max-w-sm">
            {previewMode === 'header' ? (
              <ThemedCardHeader
                name={d.tenant.name}
                categoryName={d.category.name}
                iconKey={d.category.iconKey}
                logoUrl={logoUrl}
                colors={{ themeId, primaryColor, foregroundColor, labelColor }}
              />
            ) : (
              <LoyaltyCardShell
                businessName={d.tenant.name}
                categoryName={d.category.name}
                iconKey={d.category.iconKey}
                logoUrl={logoUrl}
                colors={{ themeId, primaryColor, foregroundColor, labelColor }}
                memberCodeLabel={t('fields.memberCode', { defaultValue: 'Member code' })}
                memberCode="PK-4082"
                qrSlot={<QRCode value="https://perkorva-card.vercel.app" label={t('settings.preview')} className="mx-auto w-32" />}
                progress={{
                  earned: previewFull ? 8 : 3,
                  required: 8,
                  label: t(previewFull ? 'settings.previewProgressReady' : 'settings.previewProgress', { unit: d.category.unitLabel.plural }),
                }}
              />
            )}
          </div>
        </div>
        <p className={`text-sm ${readable ? 'text-success-600' : 'text-danger-600'}`}>
          {t(readable ? 'settings.contrastOk' : 'settings.contrastLow', {
            ratio: ratio.toFixed(1),
            accentRatio: labelRatio.toFixed(1),
            min: MIN_CONTRAST,
          })}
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
    <Section id="settings-card" title={t('settings.cardAndRules')} status={<SaveStatus m={save} />}>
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
    <Section id="settings-notifications" title={t('settings.notifications.title')} status={<SaveStatus m={save} />}>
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
      {/* A long page with one Save per section: links to jump straight to the part you want. */}
      <nav aria-label={t('settings.jumpTo')} className="sticky top-16 z-10 -mx-1 flex gap-2 overflow-x-auto bg-[#f5f5f5]/95 px-1 py-2 backdrop-blur dark:bg-[#14161b]/95">
        {(
          [
            ['settings-profile', t('settings.profile')],
            ['settings-category', t('categoryChange.title')],
            ['settings-branding', t('settings.branding')],
            ['settings-card', t('settings.cardAndRules')],
            ['settings-notifications', t('settings.notifications.title')],
          ] as const
        ).map(([id, label]) => (
          <a key={id} href={`#${id}`} className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-charcoal/15 bg-white px-3.5 text-sm font-medium whitespace-nowrap transition hover:bg-charcoal/5 dark:border-white/15 dark:bg-charcoal-soft dark:hover:bg-white/10">
            {label}
          </a>
        ))}
      </nav>
      <ProfileSection />
      <Card id="settings-category" className="flex scroll-mt-20 flex-wrap items-center justify-between gap-3">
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
