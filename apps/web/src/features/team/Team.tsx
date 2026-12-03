import { GRANTABLE_PERMISSIONS, TENANT_ROLES } from '@lp/contracts';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Select, Spinner, Tabs } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useBranches, useInvalidateTenant, useInvitations, useMembers, useRoster, useServices } from '../../lib/queries.js';
import { isCancelled, useReauth } from '../../lib/reauth.js';
import type { Member, Membership, StaffMember } from '../../lib/types.js';

type Role = Membership['role'];

/** Locations picker; hidden when the business has a single location. */
function BranchPicker({ value, onChange, idPrefix }: { value: string[]; onChange: (v: string[]) => void; idPrefix: string }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const branches = useBranches(d.tenant.slug);
  const items = branches.data?.items.filter((b) => b.status === 'active') ?? [];
  if (items.length < 2) return null;
  return (
    <fieldset id={`${idPrefix}-branches`}>
      <legend className="mb-1 text-sm font-medium">{t('team.locations')}</legend>
      <p className="text-sm text-neutral-500">{t('team.locationsHint')}</p>
      <div className="flex flex-wrap gap-x-4">
        {items.map((b) => (
          <Checkbox key={b.id} label={b.name} checked={value.includes(b.id)} onChange={(e) => onChange(e.target.checked ? [...value, b.id] : value.filter((x) => x !== b.id))} />
        ))}
      </div>
    </fieldset>
  );
}

/** Invite an app user (owner: any role; manager: staff only). Owner invitations need re-auth. */
export function InviteForm({ onDone }: { onDone?: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const reauth = useReauth();
  const roles: Role[] = d.membership.role === 'owner' ? [...TENANT_ROLES] : ['staff'];
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('staff');
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [createStaffProfile, setCreateStaffProfile] = useState(true);
  const invite = useMutation({
    mutationFn: () =>
      reauth.run(() => api(`/t/${d.tenant.slug}/invitations`, { method: 'POST', body: { email: email.trim(), role, branchIds, createStaffProfile } })),
    onSuccess: async () => {
      setEmail('');
      await invalidate();
      onDone?.();
    },
  });
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (validEmail) invite.mutate();
      }}
    >
      {reauth.dialog}
      {invite.isError && !isCancelled(invite.error) ? (
        <Alert tone="danger">{isApiError(invite.error, 'PLAN_LIMIT_REACHED') ? t('team.seatsLimit') : errorMessage(t, invite.error)}</Alert>
      ) : null}
      {invite.isSuccess ? <Alert tone="success">{t('team.invited')}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="inv-email" label={t('fields.email')}>
          <Input id="inv-email" type="email" dir="ltr" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field id="inv-role" label={t('team.role')}>
          <Select id="inv-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {t(`roles.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <BranchPicker idPrefix="inv" value={branchIds} onChange={setBranchIds} />
      <Checkbox label={t('team.alsoRoster')} checked={createStaffProfile} onChange={(e) => setCreateStaffProfile(e.target.checked)} />
      <div>
        <Button type="submit" disabled={!validEmail || invite.isPending}>
          {t('team.sendInvitation')}
        </Button>
      </div>
    </form>
  );
}

function MemberEditor({ member, onDone }: { member: Member; onDone: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const reauth = useReauth();
  const [role, setRole] = useState<Role>(member.role);
  const [branchIds, setBranchIds] = useState(member.branchIds);
  const [extra, setExtra] = useState(member.extraPermissions);
  const canRoles = can(d, 'staff:roles');
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      if (role !== member.role) body.role = role;
      if (branchIds.join() !== member.branchIds.join()) body.branchIds = branchIds;
      if (extra.join() !== member.extraPermissions.join()) body.extraPermissions = extra;
      return Object.keys(body).length ? reauth.run(() => api(`/t/${d.tenant.slug}/members/${member.id}`, { method: 'PATCH', body })) : Promise.resolve(null);
    },
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
  });
  return (
    <div className="flex flex-col gap-4">
      {reauth.dialog}
      {save.isError && !isCancelled(save.error) ? <Alert tone="danger">{errorMessage(t, save.error)}</Alert> : null}
      {canRoles ? (
        <Field id={`role-${member.id}`} label={t('team.role')}>
          <Select id={`role-${member.id}`} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {TENANT_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`roles.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <BranchPicker idPrefix={`m-${member.id}`} value={branchIds} onChange={setBranchIds} />
      {canRoles && role !== 'owner' ? (
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t('team.extraPermissions')}</legend>
          <div className="flex flex-col">
            {GRANTABLE_PERMISSIONS.map((p) => (
              <Checkbox key={p} label={t(`permissions.${p.replace(':', '_')}`)} checked={extra.includes(p)} onChange={(e) => setExtra(e.target.checked ? [...extra, p] : extra.filter((x) => x !== p))} />
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="flex gap-3">
        <Button disabled={save.isPending} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}

function AppUsers() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const manage = can(d, 'staff:manage');
  const members = useMembers(slug);
  const invitations = useInvitations(slug, manage);
  const branches = useBranches(slug);
  const invalidate = useInvalidateTenant(slug);
  const [editing, setEditing] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => api(`/t/${slug}${path}`, { method: body ? 'PATCH' : 'POST', ...(body ? { body } : {}) }),
    onSuccess: () => invalidate(),
  });
  const mayManage = (m: Member) => manage && !m.isYou && (d.membership.role === 'owner' || m.role === 'staff');
  const branchName = (id: string) => branches.data?.items.find((b) => b.id === id)?.name ?? '';
  const seats = d.entitlements.values.seats_limit;

  if (members.isPending) return <Spinner label={t('common.loading')} />;
  if (members.isError) return <Alert tone="danger">{errorMessage(t, members.error)}</Alert>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('home.seatsUsage', { used: d.usage.seats, limit: typeof seats === 'number' ? seats : '∞' })}</p>
        {manage && !inviting ? <Button onClick={() => setInviting(true)}>{t('team.invite')}</Button> : null}
      </div>
      {inviting ? (
        <Card className="flex flex-col gap-3">
          <InviteForm />
          <div>
            <Button variant="secondary" onClick={() => setInviting(false)}>
              {t('common.close')}
            </Button>
          </div>
        </Card>
      ) : null}
      {action.isError ? (
        <Alert tone="danger">{isApiError(action.error, 'LAST_OWNER') ? t('errors.LAST_OWNER') : errorMessage(t, action.error)}</Alert>
      ) : null}
      <ul className="flex flex-col gap-3">
        {members.data.items.map((m) => (
          <li key={m.id}>
            <Card>
              {editing === m.id ? (
                <MemberEditor member={m} onDone={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {m.displayName} {m.isYou ? <Badge>{t('team.you')}</Badge> : null} {m.status === 'suspended' ? <Badge tone="danger">{t('team.suspended')}</Badge> : null}
                    </p>
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      <span dir="ltr">{m.email}</span> · {t(`roles.${m.role}`)}
                      {m.branchIds.length ? ` · ${m.branchIds.map(branchName).join(', ')}` : ''}
                    </p>
                  </div>
                  {mayManage(m) ? (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" onClick={() => setEditing(m.id)}>
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={action.isPending}
                        onClick={() => action.mutate({ path: `/members/${m.id}`, body: { status: m.status === 'active' ? 'suspended' : 'active' } })}
                      >
                        {m.status === 'active' ? t('team.suspend') : t('team.reactivate')}
                      </Button>
                      <Button
                        variant="danger"
                        disabled={action.isPending}
                        onClick={() => {
                          if (window.confirm(t('team.removeConfirm', { name: m.displayName }))) action.mutate({ path: `/members/${m.id}/remove` });
                        }}
                      >
                        {t('team.remove')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
      {manage && invitations.data?.items.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">{t('team.pending')}</h2>
          <ul className="flex flex-col gap-2">
            {invitations.data.items.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 px-4 py-2 dark:border-neutral-700">
                <span>
                  <span dir="ltr">{inv.email}</span> · {t(`roles.${inv.role}`)} ·{' '}
                  {inv.status === 'expired' ? <Badge tone="warning">{t('team.expired')}</Badge> : t('team.expires', { date: formatDate(inv.expiresAt, i18n.language) })}
                </span>
                <span className="flex gap-2">
                  <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate({ path: `/invitations/${inv.id}/resend` })}>
                    {t('team.resend')}
                  </Button>
                  <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate({ path: `/invitations/${inv.id}/revoke` })}>
                    {t('team.revoke')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** Add or edit a roster entry (a person who performs services; login optional, DEC-31). */
export function RosterForm({ entry, onDone }: { entry?: StaffMember; onDone: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const invalidate = useInvalidateTenant(slug);
  const members = useMembers(slug, can(d, 'staff:read'));
  const roster = useRoster(slug);
  const services = useServices(slug);
  const [displayName, setDisplayName] = useState(entry?.displayName ?? '');
  const [title, setTitle] = useState(entry?.title ?? '');
  const [membershipId, setMembershipId] = useState(entry?.membershipId ?? '');
  const [serviceIds, setServiceIds] = useState(entry?.serviceIds ?? []);
  const save = useMutation({
    mutationFn: () => {
      const body = { displayName: displayName.trim(), title: title.trim() || null, membershipId: membershipId || null, serviceIds };
      return entry ? api(`/t/${slug}/staff-members/${entry.id}`, { method: 'PATCH', body }) : api(`/t/${slug}/staff-members`, { method: 'POST', body });
    },
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
  });
  // Accounts that are not linked to another roster entry yet.
  const linked = new Set(roster.data?.items.filter((r) => r.id !== entry?.id).map((r) => r.membershipId));
  const linkable = members.data?.items.filter((m) => !linked.has(m.id)) ?? [];
  const activeServices = services.data?.items.filter((s) => s.status === 'active') ?? [];
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (displayName.trim()) save.mutate();
      }}
    >
      {save.isError ? <Alert tone="danger">{errorMessage(t, save.error)}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ro-name" label={t('team.displayName')}>
          <Input id="ro-name" maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </Field>
        <Field id="ro-title" label={t('team.jobTitle')}>
          <Input id="ro-title" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {linkable.length ? (
          <Field id="ro-account" label={t('team.linkedAccount')}>
            <Select id="ro-account" value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
              <option value="">{t('team.noAccount')}</option>
              {linkable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      {activeServices.length ? (
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t('team.performs')}</legend>
          <div className="flex flex-wrap gap-x-4">
            {activeServices.map((s) => (
              <Checkbox key={s.id} label={s.name} checked={serviceIds.includes(s.id)} onChange={(e) => setServiceIds(e.target.checked ? [...serviceIds, s.id] : serviceIds.filter((x) => x !== s.id))} />
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="flex gap-3">
        <Button type="submit" disabled={!displayName.trim() || save.isPending}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

function Roster() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const manage = can(d, 'staff:manage');
  const roster = useRoster(slug);
  const members = useMembers(slug, can(d, 'staff:read'));
  const services = useServices(slug);
  const invalidate = useInvalidateTenant(slug);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (s: StaffMember) => api(`/t/${slug}/staff-members/${s.id}`, { method: 'PATCH', body: { status: s.status === 'active' ? 'inactive' : 'active' } }),
    onSuccess: () => invalidate(),
  });
  if (roster.isPending) return <Spinner label={t('common.loading')} />;
  if (roster.isError) return <Alert tone="danger">{errorMessage(t, roster.error)}</Alert>;
  const memberName = (id: string | null) => members.data?.items.find((m) => m.id === id)?.displayName;
  const serviceName = (id: string) => services.data?.items.find((s) => s.id === id)?.name;
  return (
    <div className="flex flex-col gap-4">
      {manage && editing === null ? (
        <div>
          <Button onClick={() => setEditing('new')}>{t('team.addPerson')}</Button>
        </div>
      ) : null}
      {editing === 'new' ? (
        <Card>
          <RosterForm onDone={() => setEditing(null)} />
        </Card>
      ) : null}
      {toggle.isError ? <Alert tone="danger">{errorMessage(t, toggle.error)}</Alert> : null}
      {!roster.data.items.length && editing === null ? <Alert tone="info">{t('team.rosterEmpty')}</Alert> : null}
      <ul className="flex flex-col gap-3">
        {roster.data.items.map((s) => (
          <li key={s.id}>
            <Card>
              {editing === s.id ? (
                <RosterForm entry={s} onDone={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {s.displayName} {s.title ? <span className="font-normal text-neutral-500">· {s.title}</span> : null}{' '}
                      {s.status === 'inactive' ? <Badge>{t('team.inactive')}</Badge> : null}
                    </p>
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      {s.membershipId ? t('team.linkedTo', { name: memberName(s.membershipId) ?? '…' }) : t('team.noAccount')}
                      {s.serviceIds.length ? ` · ${s.serviceIds.map(serviceName).filter(Boolean).join(', ')}` : ''}
                    </p>
                  </div>
                  {manage ? (
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => setEditing(s.id)}>
                        {t('common.edit')}
                      </Button>
                      <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}>
                        {s.status === 'active' ? t('team.deactivate') : t('team.reactivate')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** B-15 Team (`/t/:slug/team`, staff:read; actions staff:manage / staff:roles). */
export function Team() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'users' | 'roster'>('users');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('team.title')}</h1>
      <Tabs
        label={t('team.title')}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'users', label: t('team.appUsers') },
          { id: 'roster', label: t('team.roster') },
        ]}
      />
      {tab === 'users' ? <AppUsers /> : <Roster />}
    </div>
  );
}
