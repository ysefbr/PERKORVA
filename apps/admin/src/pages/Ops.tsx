import { Alert, Badge, Button, Card, Checkbox, Field, Input, Select, Skeleton, TableWrap } from '@lp/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, ApiError, cursorQuery, errorText } from '../lib/api.js';
import { date, dateTime } from '../lib/format.js';
import { REAUTH_CANCELLED, useMe, useReauth } from '../Shell.js';
import { ReasonDialog } from './common.js';
import { statusTone } from './Subscriptions.js';
import { groupConfig } from '../lib/config-groups.js';

/** A-09 users, A-10 support, A-11 audit, A-12 operations, A-13 configuration, A-14 approvals, A-16 loyalty monitor. */
const errOf = (t: Parameters<typeof errorText>[0], e: unknown) => (e && !(e instanceof ApiError && e.code === REAUTH_CANCELLED) ? errorText(t, e) : null);
const pct = (r: number) => `${(r * 100).toFixed(1)} %`;

// ───────────────────────────── A-16 loyalty monitor ─────────────────────────────

interface Monitor {
  windowDays: number;
  distribution: { categoryCode: string; categoryName: string; earningModel: string; rewardType: string; programStatus: string; count: number }[];
  withoutActiveProgram: { id: string; name: string; slug: string; status: string; categoryCode: string; programStatus: string }[];
  firstRewardDays: { categoryCode: string; categoryName: string; medianDays: number | null; programs: number }[];
  anomalies: { tenantId: string; tenant: { id: string; name: string; categoryCode: string }; visits: number; overrideRate: number; cooldownOverrideRate: number; reviewRate: number; largeAdjustments: number; writeOffs: number; flags: string[] }[];
}

export function LoyaltyMonitor() {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState({ categoryCode: '', earningModel: '' });
  const q = useQuery({ queryKey: ['monitor', f, i18n.language], queryFn: () => api<Monitor>(`/loyalty-monitor${cursorQuery({ ...f, locale: i18n.language })}`) });
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold">{t('nav.monitor')}</h1>
      <div className="flex flex-wrap gap-3">
        <Field id="mc" label={t('p10.category')}>
          <Input id="mc" placeholder="code" value={f.categoryCode} onChange={(e) => setF({ ...f, categoryCode: e.target.value.trim() })} />
        </Field>
        <Field id="mm" label={t('ent.earning_models')}>
          <Select id="mm" value={f.earningModel} onChange={(e) => setF({ ...f, earningModel: e.target.value })}>
            <option value="">{t('common.any')}</option>
            {['per_visit', 'per_service', 'per_amount'].map((m) => (
              <option key={m} value={m}>
                {t(`models.${m}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {q.isPending ? <Skeleton className="h-48" /> : null}
      {q.isError ? <Alert tone="danger">{errorText(t, q.error)}</Alert> : null}
      {q.data ? (
        <>
          <section>
            <h2 className="mb-2 font-semibold">{t('monitor.anomalies', { days: q.data.windowDays })}</h2>
            {q.data.anomalies.length ? (
              <TableWrap>
                <table className="w-full min-w-[44rem] text-sm">
                <thead className="text-neutral-500">
                  <tr>
                    <th className="py-1 text-start font-medium">{t('subs.business')}</th>
                    <th className="py-1 text-end font-medium">{t('monitor.visits')}</th>
                    <th className="py-1 text-end font-medium">{t('monitor.overrides')}</th>
                    <th className="py-1 text-end font-medium">{t('monitor.cooldown')}</th>
                    <th className="py-1 text-end font-medium">{t('monitor.review')}</th>
                    <th className="py-1 text-end font-medium">{t('monitor.adjustments')}</th>
                    <th className="py-1 text-end font-medium">{t('monitor.writeOffs')}</th>
                    <th className="py-1 text-start font-medium">{t('monitor.flags')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
                  {q.data.anomalies.map((a) => (
                    <tr key={a.tenantId}>
                      <td className="py-1">
                        <Link className="underline" to={`/tenants/${a.tenantId}`}>
                          {a.tenant.name}
                        </Link>
                      </td>
                      <td className="py-1 text-end">{a.visits}</td>
                      <td className="py-1 text-end">{pct(a.overrideRate)}</td>
                      <td className="py-1 text-end">{pct(a.cooldownOverrideRate)}</td>
                      <td className="py-1 text-end">{pct(a.reviewRate)}</td>
                      <td className="py-1 text-end">{a.largeAdjustments}</td>
                      <td className="py-1 text-end">{a.writeOffs}</td>
                      <td className="py-1">
                        {a.flags.map((x) => (
                          <Badge key={x} tone="warning">
                            {t(`flags.${x}`)}
                          </Badge>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </TableWrap>
            ) : (
              <p className="text-neutral-500">{t('monitor.noAnomalies')}</p>
            )}
          </section>
          <section>
            <h2 className="mb-2 font-semibold">{t('monitor.distribution')}</h2>
            <TableWrap>
              <table className="w-full min-w-[28rem] text-sm">
              <tbody>
                {q.data.distribution.map((d, i) => (
                  <tr key={i}>
                    <td className="pe-4">{d.categoryName}</td>
                    <td className="pe-4">{t(`models.${d.earningModel}`)}</td>
                    <td className="pe-4">{t(`rewardType.${d.rewardType}`)}</td>
                    <td className="pe-4">{t(`programStatus.${d.programStatus}`)}</td>
                    <td className="text-end font-semibold">{d.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </TableWrap>
          </section>
          <section>
            <h2 className="mb-2 font-semibold">{t('monitor.firstReward')}</h2>
            <ul className="text-sm">
              {q.data.firstRewardDays.map((f2) => (
                <li key={f2.categoryCode}>
                  {f2.categoryName}: {f2.medianDays === null ? '—' : t('monitor.days', { count: f2.medianDays })} ({t('monitor.programs', { count: f2.programs })})
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="mb-2 font-semibold">{t('monitor.without')}</h2>
            <ul className="text-sm">
              {q.data.withoutActiveProgram.map((x) => (
                <li key={x.id}>
                  <Link className="underline" to={`/tenants/${x.id}`}>
                    {x.name}
                  </Link>{' '}
                  · {t(`tenantStatus.${x.status}`)} · {t(`programStatus.${x.programStatus}`)}
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
}

// ───────────────────────────── A-14 approvals ─────────────────────────────

interface Approval {
  id: string;
  action: string;
  reason: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  requestedBy: { id: string; email: string };
  approvedBy: string | null;
  rejectedBy: string | null;
  tenant: { id: string; name: string; slug: string; archivedAt: string | null; purgeAllowedFrom: string | null };
}

export function Approvals() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const qc = useQueryClient();
  const { run, dialog } = useReauth();
  const [status, setStatus] = useState('pending');
  const list = useQuery({ queryKey: ['approvals', status], queryFn: () => api<{ items: Approval[]; purgeAfterDays: number }>(`/approvals${cursorQuery({ status })}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['approvals'] });
  const decide = useMutation({ mutationFn: (v: { id: string; d: 'approve' | 'reject' }) => v.d === 'approve' ? run(() => api(`/approvals/${v.id}/approve`, { method: 'POST', body: {} })) : api(`/approvals/${v.id}/reject`, { method: 'POST', body: {} }), onSuccess: refresh });
  const purge = useMutation({ mutationFn: (a: Approval) => run(() => api<{ deleted: Record<string, number> }>(`/tenants/${a.tenant.id}/purge`, { method: 'POST', body: { approvalId: a.id } })), onSuccess: refresh });
  const canPurge = me.platformRoles.includes('super_admin');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.approvals')}</h1>
      <Alert tone="info">{t('approvals.note', { days: list.data?.purgeAfterDays ?? 90 })}</Alert>
      <Select className="w-48" aria-label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
        {['pending', 'approved', 'executed', 'rejected', 'expired'].map((s) => (
          <option key={s} value={s}>
            {t(`approvalStatus.${s}`)}
          </option>
        ))}
      </Select>
      {decide.isError ? <Alert tone="danger">{errorText(t, decide.error)}</Alert> : null}
      {errOf(t, purge.error) ? <Alert tone="danger">{errOf(t, purge.error)}</Alert> : null}
      {purge.isSuccess ? <Alert tone="success">{t('approvals.purged', { list: Object.entries(purge.data.deleted).map(([k, v]) => `${k}: ${v}`).join(', ') })}</Alert> : null}
      {list.isPending ? <Skeleton className="h-32" /> : null}
      {list.data && !list.data.items.length ? <p className="text-neutral-500">{t('common.empty')}</p> : null}
      {list.data?.items.map((a) => {
        const mine = a.requestedBy.id === me.user.id;
        const ready = a.tenant.purgeAllowedFrom ? new Date(a.tenant.purgeAllowedFrom) <= new Date() : false;
        return (
          <Card key={a.id} className="flex flex-col gap-2 text-sm">
            <p className="font-semibold">
              {t('approvals.purgeOf')}{' '}
              <Link className="underline" to={`/tenants/${a.tenant.id}`}>
                {a.tenant.name}
              </Link>{' '}
              <Badge tone={statusTone(a.status)}>{t(`approvalStatus.${a.status}`)}</Badge>
            </p>
            <p>“{a.reason}”</p>
            <p className="text-neutral-500">
              {t('approvals.requested', { who: a.requestedBy.email, date: dateTime(a.createdAt, i18n.language) })}
              {a.status === 'pending' ? ` · ${t('approvals.expires', { date: dateTime(a.expiresAt, i18n.language) })}` : ''}
              {a.approvedBy ? ` · ${t('approvals.approvedBy', { who: a.approvedBy })}` : ''}
              {a.rejectedBy ? ` · ${t('approvals.rejectedBy', { who: a.rejectedBy })}` : ''}
            </p>
            <p className="text-neutral-500">{t('approvals.allowedFrom', { date: date(a.tenant.purgeAllowedFrom, i18n.language) })}</p>
            <div className="flex flex-wrap gap-2">
              {a.status === 'pending' && !mine ? (
                <>
                  <Button disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, d: 'approve' })}>
                    {t('approvals.approve')}
                  </Button>
                  <Button variant="secondary" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, d: 'reject' })}>
                    {t('approvals.reject')}
                  </Button>
                </>
              ) : null}
              {a.status === 'pending' && mine ? <span className="text-neutral-500">{t('approvals.waitSecond')}</span> : null}
              {a.status === 'approved' && canPurge ? (
                <Button variant="danger" disabled={!ready || purge.isPending} onClick={() => purge.mutate(a)}>
                  {t('approvals.execute')}
                </Button>
              ) : null}
            </div>
          </Card>
        );
      })}
      {dialog}
    </div>
  );
}

// ───────────────────────────── A-10 support actions ─────────────────────────────

interface Lookup {
  users: { id: string; email: string; fullName: string; status: string; emailVerified: boolean; mfaEnabled: boolean; lockedUntil: string | null; failedLogins: number; memberships: { tenantId: string; name: string; role: string; status: string }[] }[];
  invitations: { id: string; email: string; role: string; expiresAt: string; tenant: { id: string; name: string } }[];
}

export function Support() {
  const { t, i18n } = useTranslation();
  const [email, setEmail] = useState('');
  const [action, setAction] = useState<{ kind: 'unlock' | 'mfa' | 'invite'; id: string; label: string } | null>(null);
  const [check, setCheck] = useState({ identityVerified: false, requestFromAccountHolder: false });
  const lookup = useMutation({ mutationFn: () => api<Lookup>(`/support/users${cursorQuery({ email: email.trim() })}`) });
  const act = useMutation({
    mutationFn: (reason: string) => {
      const a = action!;
      const path = a.kind === 'unlock' ? '/support/unlock-user' : a.kind === 'mfa' ? '/support/reset-owner-mfa' : '/support/resend-invitation';
      const target = a.kind === 'invite' ? { invitationId: a.id } : { userId: a.id };
      return api(path, { method: 'POST', body: { ...target, reason, checklist: check } });
    },
    onSuccess: () => {
      setAction(null);
      lookup.mutate();
    },
  });
  const open = (kind: 'unlock' | 'mfa' | 'invite', id: string, label: string) => {
    setCheck({ identityVerified: false, requestFromAccountHolder: false });
    act.reset();
    setAction({ kind, id, label });
  };
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.support')}</h1>
      <Alert tone="info">{t('support.note')}</Alert>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          lookup.mutate();
        }}
      >
        <Field id="se" label={t('signIn.email')}>
          <Input id="se" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Button type="submit" disabled={email.trim().length < 3 || lookup.isPending}>
          {t('common.search')}
        </Button>
      </form>
      {lookup.isError ? <Alert tone="danger">{errorText(t, lookup.error)}</Alert> : null}
      {act.isSuccess ? <Alert tone="success">{t('support.done')}</Alert> : null}
      {lookup.data?.users.map((u) => (
        <Card key={u.id} className="flex flex-col gap-2 text-sm">
          <p className="font-semibold">
            {u.fullName} · {u.email} <Badge tone={u.status === 'active' ? 'success' : 'danger'}>{t(`userStatus.${u.status}`, { defaultValue: u.status })}</Badge>
          </p>
          <p className="text-neutral-500">
            {t('support.facts', { mfa: u.mfaEnabled ? t('common.yes') : t('common.no'), verified: u.emailVerified ? t('common.yes') : t('common.no'), failed: u.failedLogins })}
            {u.lockedUntil ? ` · ${t('support.lockedUntil', { date: dateTime(u.lockedUntil, i18n.language) })}` : ''}
          </p>
          <p>{u.memberships.map((m) => `${m.name} (${t(`role.${m.role}`, { defaultValue: m.role })})`).join(' · ') || t('support.noMemberships')}</p>
          <div className="flex flex-wrap gap-2">
            {u.status === 'locked' || u.lockedUntil ? (
              <Button variant="secondary" onClick={() => open('unlock', u.id, u.email)}>
                {t('support.unlock')}
              </Button>
            ) : null}
            {u.mfaEnabled && u.memberships.some((m) => m.role === 'owner') ? (
              <Button variant="secondary" onClick={() => open('mfa', u.id, u.email)}>
                {t('support.resetMfa')}
              </Button>
            ) : null}
          </div>
        </Card>
      ))}
      {lookup.data?.invitations.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">{t('support.invitations')}</h2>
          {lookup.data.invitations.map((i) => (
            <Card key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {i.email} · {i.tenant.name} · {t(`role.${i.role}`, { defaultValue: i.role })} · {t('support.expires', { date: date(i.expiresAt, i18n.language) })}
              </span>
              <Button variant="secondary" onClick={() => open('invite', i.id, i.email)}>
                {t('support.resend')}
              </Button>
            </Card>
          ))}
        </section>
      ) : null}
      {lookup.data && !lookup.data.users.length && !lookup.data.invitations.length ? <p className="text-neutral-500">{t('common.empty')}</p> : null}
      {action ? (
        <ReasonDialog title={t(`support.title.${action.kind}`, { who: action.label })} confirmLabel={t('common.confirm')} danger={action.kind === 'mfa'} pending={act.isPending} error={errOf(t, act.error)} onConfirm={(r) => act.mutate(r)} onClose={() => setAction(null)}>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('support.checklist')}</legend>
            <Checkbox label={t('support.identity')} checked={check.identityVerified} onChange={(e) => setCheck({ ...check, identityVerified: e.target.checked })} />
            <Checkbox label={t('support.holder')} checked={check.requestFromAccountHolder} onChange={(e) => setCheck({ ...check, requestFromAccountHolder: e.target.checked })} />
          </fieldset>
        </ReasonDialog>
      ) : null}
    </div>
  );
}

// ───────────────────────────── A-09 platform users ─────────────────────────────

const ROLES = ['super_admin', 'billing_admin', 'support'] as const;

export function Users() {
  const { t } = useTranslation();
  const me = useMe();
  const qc = useQueryClient();
  const { run, dialog } = useReauth();
  const list = useQuery({ queryKey: ['platform-users'], queryFn: () => api<{ items: { id: string; email: string; fullName: string; status: string; mfaEnabled: boolean; roles: string[] }[] }>('/users') });
  const [grant, setGrant] = useState<{ email: string; roles: string[] } | null>(null);
  const [edit, setEdit] = useState<{ id: string; email: string; roles: string[]; kind: 'roles' | 'mfa' } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform-users'] });
  const doGrant = useMutation({ mutationFn: (reason: string) => run(() => api('/users', { method: 'POST', body: { ...grant!, reason } })), onSuccess: () => {
      setGrant(null);
      void refresh();
    } });
  const doEdit = useMutation({
    mutationFn: (reason: string) => run(() => (edit!.kind === 'roles' ? api(`/users/${edit!.id}`, { method: 'PATCH', body: { roles: edit!.roles, reason } }) : api(`/users/${edit!.id}/reset-mfa`, { method: 'POST', body: { reason } }))),
    onSuccess: () => {
      setEdit(null);
      void refresh();
    },
  });
  const roleBoxes = (value: string[], onChange: (v: string[]) => void) => (
    <fieldset className="flex flex-wrap gap-4">
      {ROLES.map((r) => (
        <Checkbox key={r} label={t(`roles.${r}`)} checked={value.includes(r)} onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))} />
      ))}
    </fieldset>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('nav.users')}</h1>
        <Button onClick={() => setGrant({ email: '', roles: ['support'] })}>{t('users.grant')}</Button>
      </div>
      <Alert tone="info">{t('users.note')}</Alert>
      {list.isPending ? <Skeleton className="h-32" /> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {list.data?.items.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              {u.fullName} · {u.email} · {u.roles.length ? u.roles.map((r) => t(`roles.${r}`)).join(', ') : t('users.noRole')} · MFA {u.mfaEnabled ? t('common.yes') : t('common.no')}
            </span>
            {u.id !== me.user.id ? (
              <span className="flex gap-2">
                <Button variant="secondary" onClick={() => setEdit({ id: u.id, email: u.email, roles: u.roles, kind: 'roles' })}>
                  {t('users.roles')}
                </Button>
                {u.mfaEnabled ? (
                  <Button variant="secondary" onClick={() => setEdit({ id: u.id, email: u.email, roles: u.roles, kind: 'mfa' })}>
                    {t('users.resetMfa')}
                  </Button>
                ) : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {grant ? (
        <ReasonDialog title={t('users.grant')} body={t('users.grantBody')} confirmLabel={t('users.grant')} pending={doGrant.isPending} error={errOf(t, doGrant.error)} onConfirm={(r) => doGrant.mutate(r)} onClose={() => setGrant(null)}>
          <Field id="ug-email" label={t('signIn.email')}>
            <Input id="ug-email" value={grant.email} onChange={(e) => setGrant({ ...grant, email: e.target.value })} />
          </Field>
          {roleBoxes(grant.roles, (roles) => setGrant({ ...grant, roles }))}
        </ReasonDialog>
      ) : null}
      {edit ? (
        <ReasonDialog title={edit.kind === 'roles' ? t('users.rolesOf', { who: edit.email }) : t('users.resetMfaOf', { who: edit.email })} body={edit.kind === 'mfa' ? t('users.mfaBody') : t('users.rolesBody')} confirmLabel={t('common.confirm')} danger={edit.kind === 'mfa' || !edit.roles.length} pending={doEdit.isPending} error={errOf(t, doEdit.error)} onConfirm={(r) => doEdit.mutate(r)} onClose={() => setEdit(null)}>
          {edit.kind === 'roles' ? roleBoxes(edit.roles, (roles) => setEdit({ ...edit, roles })) : null}
        </ReasonDialog>
      ) : null}
      {dialog}
    </div>
  );
}

// ───────────────────────────── A-11 audit ─────────────────────────────

export function AuditLog() {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState({ actor: '', action: '', categoryCode: '', actorType: '', from: '', to: '' });
  const list = useInfiniteQuery({
    queryKey: ['platform-audit', f],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ scoped: boolean; items: { id: string; at: string; actorType: string; actorEmail: string | null; action: string; reason: string | null; metadata: Record<string, unknown>; tenant: { id: string; name: string } | null }[]; nextCursor: string | null }>(`/audit${cursorQuery({ ...f, cursor: pageParam, limit: '50' })}`),
    getNextPageParam: (l) => l.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.audit')}</h1>
      {list.data?.pages[0]?.scoped ? <Alert tone="info">{t('audit.scoped')}</Alert> : null}
      <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Field id="aa" label={t('audit.actor')}>
          <Input id="aa" value={f.actor} onChange={(e) => set('actor', e.target.value)} />
        </Field>
        <Field id="ac" label={t('audit.action')}>
          <Input id="ac" dir="ltr" placeholder="billing, platform.tenant_data_read…" value={f.action} onChange={(e) => set('action', e.target.value.trim())} />
        </Field>
        <Field id="ak" label={t('p10.category')}>
          <Input id="ak" value={f.categoryCode} onChange={(e) => set('categoryCode', e.target.value.trim())} />
        </Field>
        <Field id="at" label={t('audit.actorType')}>
          <Select id="at" value={f.actorType} onChange={(e) => set('actorType', e.target.value)}>
            <option value="">{t('common.any')}</option>
            {['user', 'platform', 'system', 'customer'].map((x) => (
              <option key={x} value={x}>
                {t(`actorType.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="af" label={t('audit.from')}>
          <Input id="af" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} />
        </Field>
        <Field id="ato" label={t('audit.to')}>
          <Input id="ato" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} />
        </Field>
      </div>
      {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 text-sm dark:divide-neutral-700">
        {items.map((a) => (
          <li key={a.id} className="flex flex-col gap-0.5 py-2">
            <span>
              {dateTime(a.at, i18n.language)} · {t(`actorType.${a.actorType}`)} {a.actorEmail ?? ''} · <span className="font-mono">{a.action}</span>
              {a.tenant ? (
                <>
                  {' '}
                  ·{' '}
                  <Link className="underline" to={`/tenants/${a.tenant.id}`}>
                    {a.tenant.name}
                  </Link>
                </>
              ) : null}
            </span>
            {a.reason ? <span className="text-neutral-500">“{a.reason}”</span> : null}
            <details>
              <summary className="cursor-pointer text-xs text-neutral-500">{t('audit.details')}</summary>
              <pre className="overflow-x-auto text-xs" dir="ltr">
                {JSON.stringify(a.metadata, null, 2)}
              </pre>
            </details>
          </li>
        ))}
      </ul>
      {list.hasNextPage ? (
        <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
          {t('common.more')}
        </Button>
      ) : null}
    </div>
  );
}

// ───────────────────────────── A-12 operations ─────────────────────────────

interface ProviderHealth {
  provider: 'apple' | 'google';
  enabled: boolean;
  status: string;
  detail: string | null;
  checkedAt: string | null;
  certificateExpiresAt: string | null;
  certificateDaysLeft: number | null;
  issuerStatus: string | null;
  activePasses: number;
  attempts24h: number;
  successRate24h: number | null;
  deadLetters24h: number;
  p95DeliverySeconds: number | null;
  undelivered: number;
  undeliveredOld: number;
}
const providerName = (p: string) => (p === 'apple' ? 'Apple Wallet' : 'Google Wallet');

/** A-12 Wallet health and jobs (§18.12): provider status, delivery metrics, alerts, dead letters with retry. */
export function Operations() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const health = useQuery({ queryKey: ['wallet-health'], queryFn: () => api<{ providers: ProviderHealth[]; alerts: { code: string; provider?: string; value?: number }[]; deadLetters: number }>('/wallet-health') });
  const dead = useQuery({ queryKey: ['dead-letters'], queryFn: () => api<{ items: { id: string; queue: string; deadLetter: boolean; error: string; retries: number; failedAt: string | null; data: unknown }[] }>('/jobs/dead-letter') });
  const retry = useMutation({
    mutationFn: (id: string) => api(`/jobs/${id}/retry`, { method: 'POST', body: {} }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['dead-letters'] }), qc.invalidateQueries({ queryKey: ['wallet-health'] })]),
  });
  const tone = (status: string) => (status === 'ok' ? 'success' : status === 'not_configured' ? 'neutral' : 'danger');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.operations')}</h1>
      {health.isError ? <Alert tone="danger">{errorText(t, health.error)}</Alert> : null}
      <section className="grid gap-3 md:grid-cols-2" aria-label={t('wallet.title')}>
        {health.data?.providers.map((p) => (
          <Card key={p.provider} className="flex flex-col gap-2 text-sm">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {providerName(p.provider)} <Badge tone={tone(p.status)}>{t(`wallet.status.${p.status}`)}</Badge>
            </p>
            <p>
              {t('wallet.flag')}: {p.enabled ? t('common.yes') : t('common.no')}
              {p.checkedAt ? ` · ${t('wallet.checked', { date: dateTime(p.checkedAt, i18n.language) })}` : ''}
            </p>
            {p.certificateExpiresAt ? <p>{t('wallet.certificate', { date: dateTime(p.certificateExpiresAt, i18n.language), days: p.certificateDaysLeft })}</p> : null}
            {p.issuerStatus ? <p>{t('wallet.issuer', { status: p.issuerStatus })}</p> : null}
            {p.detail ? <p className="text-xs text-neutral-500">{p.detail}</p> : null}
            <dl className="grid grid-cols-3 gap-2">
              {(
                [
                  ['active', p.activePasses],
                  ['success', p.successRate24h === null ? '—' : `${Math.round(p.successRate24h * 1000) / 10} %`],
                  ['p95', p.p95DeliverySeconds ?? '—'],
                  ['undelivered', p.undelivered],
                  ['undeliveredOld', p.undeliveredOld],
                  ['dead', p.deadLetters24h],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-neutral-500">{t(`wallet.${k}`)}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('wallet.alerts')}</h2>
        {health.data && !health.data.alerts.length ? <p className="text-sm text-neutral-500">{t('wallet.none')}</p> : null}
        {health.data?.alerts.map((a, i) => (
          <Alert key={i} tone="warning">
            {t(`wallet.alert.${a.code}`, { provider: a.provider ? providerName(a.provider) : '', value: a.value })}
          </Alert>
        ))}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('ops.deadLetters', { count: dead.data?.items.length ?? 0 })}</h2>
        {retry.isError ? <Alert tone="danger">{errorText(t, retry.error)}</Alert> : null}
        {retry.isSuccess ? <Alert tone="success">{t('ops.retried')}</Alert> : null}
        {dead.data && !dead.data.items.length ? <p className="text-neutral-500">{t('ops.none')}</p> : null}
        <ul className="flex flex-col divide-y divide-neutral-200 text-sm dark:divide-neutral-700">
          {dead.data?.items.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-mono">{j.queue}</span>
                {j.deadLetter ? ` (${t('wallet.deadLetter')})` : ''} · {dateTime(j.failedAt, i18n.language)} · {t('ops.retries', { count: j.retries })}
                <span className="block text-xs text-danger-600">{j.error}</span>
              </span>
              <Button variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate(j.id)}>
                {t('ops.retry')}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ───────────────────────────── A-13 configuration ─────────────────────────────

const NUMERIC = ['billing.grace_days', 'billing.trial_notice_days', 'billing.renewal_notice_days', 'billing.checkout_due_days', 'billing.gateway_pending_fail_hours', 'lifecycle.suspended_to_cancelled_days', 'lifecycle.cancelled_readonly_days', 'lifecycle.archive_to_purge_days', 'lifecycle.pending_timeout_days', 'trial.default_days'];
const FLAGS = ['billing.gateway_enabled', 'wallet.apple.enabled', 'wallet.google.enabled', 'loyalty.per_amount.enabled'];

function ConfigRow({ item, onSaved }: { item: { key: string; value: unknown; updatedAt: string; updatedBy: string | null }; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const { run, dialog } = useReauth();
  const isNum = NUMERIC.includes(item.key);
  const isFlag = FLAGS.includes(item.key);
  const [text, setText] = useState(isNum ? String(item.value) : isFlag ? String(item.value) : JSON.stringify(item.value, null, 2));
  const [asking, setAsking] = useState(false);
  let parsed: unknown;
  let parseError = false;
  try {
    parsed = isNum ? Number(text) : isFlag ? text === 'true' : JSON.parse(text);
  } catch {
    parseError = true;
  }
  const save = useMutation({ mutationFn: (reason: string) => run(() => api(`/config/${item.key}`, { method: 'PUT', body: { value: parsed, reason } })), onSuccess: () => {
      setAsking(false);
      void onSaved();
    } });
  const err = errOf(t, save.error);
  const issues = save.error instanceof ApiError ? ((save.error.body.issues as { path: string; message: string }[] | undefined) ?? []) : [];
  return (
    <Card className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-mono font-semibold">{item.key}</span> <span className="text-neutral-500">· {t(`config.help.${item.key.replace(/\./g, '_')}`, { defaultValue: '' })}</span>
        </span>
        <span className="text-xs text-neutral-500">{t('config.updated', { date: dateTime(item.updatedAt, i18n.language), who: item.updatedBy ?? '—' })}</span>
      </div>
      {isFlag ? (
        <Select className="w-32" value={text} aria-label={item.key} onChange={(e) => setText(e.target.value)}>
          <option value="true">{t('common.yes')}</option>
          <option value="false">{t('common.no')}</option>
        </Select>
      ) : isNum ? (
        <Input className="w-32" type="number" dir="ltr" aria-label={item.key} value={text} onChange={(e) => setText(e.target.value)} />
      ) : (
        // Sized to its content up to 12 lines, then it scrolls; the admin can drag it taller.
        <textarea rows={Math.min(12, Math.max(3, text.split('\n').length))} className="max-h-[32rem] w-full resize-y rounded-lg border border-neutral-300 p-2 font-mono text-xs dark:border-neutral-600 dark:bg-neutral-900" dir="ltr" aria-label={item.key} value={text} onChange={(e) => setText(e.target.value)} />
      )}
      {item.key === 'billing.tax_rules' ? <p className="text-xs text-neutral-500">{t('config.taxNote')}</p> : null}
      {parseError ? <Alert tone="danger">{t('config.json')}</Alert> : null}
      {!asking && err ? <Alert tone="danger">{`${err} ${issues.map((i) => `${i.path}: ${i.message}`).join(' · ')}`}</Alert> : null}
      <div>
        <Button variant="secondary" disabled={parseError} onClick={() => setAsking(true)}>
          {t('common.save')}
        </Button>
      </div>
      {asking ? <ReasonDialog title={item.key} confirmLabel={t('common.save')} pending={save.isPending} error={err ? `${err} ${issues.map((i) => `${i.path}: ${i.message}`).join(' · ')}` : null} onConfirm={(r) => save.mutate(r)} onClose={() => setAsking(false)} /> : null}
      {dialog}
    </Card>
  );
}

export function Config() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['config'], queryFn: () => api<{ items: { key: string; value: unknown; updatedAt: string; updatedBy: string | null }[] }>('/config') });
  const [search, setSearch] = useState('');
  const groups = groupConfig(q.data?.items ?? [], search, (key) => t(`config.help.${key.replace(/\./g, '_')}`, { defaultValue: '' }));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.config')}</h1>
      <Alert tone="info">{t('config.note')}</Alert>
      <Input type="search" aria-label={t('config.search')} placeholder={t('config.search')} value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-md" />
      {q.isPending ? <Skeleton className="h-48" /> : null}
      {q.isError ? <Alert tone="danger">{errorText(t, q.error)}</Alert> : null}
      {q.data && groups.length === 0 ? <p className="text-sm text-neutral-500">{t('config.none')}</p> : null}
      {groups.map((g) => (
        <section key={g.group} className="flex flex-col gap-3" aria-labelledby={`config-${g.group}`}>
          <h2 id={`config-${g.group}`} className="text-lg font-semibold">
            {t(`config.groups.${g.group}`, { defaultValue: g.group })}
          </h2>
          {g.items.map((i) => (
            <ConfigRow key={`${i.key}-${i.updatedAt}`} item={i} onSaved={() => void qc.invalidateQueries({ queryKey: ['config'] })} />
          ))}
        </section>
      ))}
    </div>
  );
}
