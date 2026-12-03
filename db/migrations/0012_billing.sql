-- 0012_billing (plan §9.11, §15) — Phase 9: invoices with gapless numbering, payments, refunds,
-- credit notes, raw payment events, usage records. Deviations are recorded in ADR 0012.

-- ADR 0012 #2: a subscription that waits for its first payment (no trial, or a reactivation after
-- cancellation, §15.9) is `incomplete`. It is not live: it grants no entitlements and is not counted
-- by subscriptions_one_live. At most one per tenant.
alter table subscriptions drop constraint subscriptions_status_check;
alter table subscriptions add constraint subscriptions_status_check
  check (status in ('incomplete','trialing','active','past_due','suspended','cancelled','expired'));
create unique index subscriptions_one_incomplete on subscriptions (tenant_id) where status = 'incomplete';

create table invoice_number_series (
  series_key    text primary key,                          -- 'INV-2027', 'CN-2027'
  document_type text not null check (document_type in ('invoice','credit_note')),
  year          int  not null check (year between 2026 and 2100),
  prefix        text not null,
  next_number   bigint not null default 1 check (next_number >= 1),
  updated_at    timestamptz not null default now(),
  unique (document_type, year)
);
select attach_updated_at('invoice_number_series');

create table invoices (
  id                    uuid primary key,
  tenant_id             uuid not null,
  subscription_id       uuid not null,
  document_type         text not null default 'invoice' check (document_type in ('invoice','credit_note')),
  corrects_invoice_id   uuid,
  number                text unique,
  status                text not null default 'draft' check (status in ('draft','issued','paid','void','uncollectible')),
  currency              char(3) not null,
  subtotal_minor        bigint not null check (subtotal_minor >= 0),
  tax_minor             bigint not null check (tax_minor >= 0),
  stamp_duty_minor      bigint not null default 0 check (stamp_duty_minor >= 0),
  total_minor           bigint not null,
  amount_paid_minor     bigint not null default 0 check (amount_paid_minor >= 0),
  amount_credited_minor bigint not null default 0 check (amount_credited_minor >= 0),
  period_start          timestamptz,
  period_end            timestamptz,
  issued_at             timestamptz,
  due_at                timestamptz,
  paid_at               timestamptz,
  voided_at             timestamptz,
  void_reason           text,
  billing_snapshot      jsonb not null,
  pdf_object_key        text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, subscription_id) references subscriptions (tenant_id, id),
  foreign key (tenant_id, corrects_invoice_id) references invoices (tenant_id, id),
  check (total_minor = subtotal_minor + tax_minor + stamp_duty_minor),
  check ((document_type = 'credit_note') = (corrects_invoice_id is not null)),
  check ((status = 'draft') = (number is null)),
  check (status = 'draft' or issued_at is not null),
  check ((status = 'paid') = (paid_at is not null)),
  check ((status = 'void') = (voided_at is not null and void_reason is not null)),
  check (document_type = 'invoice' or status in ('draft','issued','void')),
  check (amount_paid_minor <= total_minor),
  check (amount_credited_minor <= total_minor)
);
select enable_tenant_rls('invoices'); select attach_updated_at('invoices');
create index invoices_tenant on invoices (tenant_id, issued_at desc);
create index invoices_open   on invoices (due_at) where status = 'issued';
create index invoices_subscription on invoices (tenant_id, subscription_id);

create table invoice_lines (
  id                uuid primary key,
  tenant_id         uuid not null,
  invoice_id        uuid not null,
  line_no           int  not null check (line_no >= 1),
  kind              text not null check (kind in ('subscription','proration_charge','proration_credit','adjustment','refund')),
  description       text not null,
  quantity          int  not null default 1 check (quantity >= 1),
  unit_price_minor  bigint not null,
  tax_rate_bp       int  not null check (tax_rate_bp between 0 and 10000),
  tax_minor         bigint not null,
  line_total_minor  bigint not null,
  period_start      timestamptz,
  period_end        timestamptz,
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (invoice_id, line_no),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id),
  check (unit_price_minor >= 0 or kind in ('proration_credit','adjustment')),
  check (line_total_minor = quantity * unit_price_minor + tax_minor)
);
select enable_tenant_rls('invoice_lines');

-- §15.4 invoices_guard_issued: once an invoice leaves draft, only payment, credit, void and PDF fields
-- may change; status moves only forward. Issuing (draft → issued) re-checks the totals against the lines.
create function invoices_guard_issued() returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_subtotal bigint;
  v_tax      bigint;
begin
  if old.status = 'draft' then
    if new.status <> 'draft' then
      if new.status <> 'issued' then
        raise exception 'invoice % must be issued before %', old.id, new.status using errcode = '23514';
      end if;
      select coalesce(sum(quantity * unit_price_minor), 0), coalesce(sum(tax_minor), 0)
        into v_subtotal, v_tax
        from invoice_lines where invoice_id = new.id;
      if v_subtotal <> new.subtotal_minor or v_tax <> new.tax_minor then
        raise exception 'invoice % totals do not match its lines', new.id using errcode = '23514';
      end if;
    end if;
    return new;
  end if;
  if (new.id, new.tenant_id, new.subscription_id, new.document_type, new.corrects_invoice_id, new.number,
      new.currency, new.subtotal_minor, new.tax_minor, new.stamp_duty_minor, new.total_minor,
      new.period_start, new.period_end, new.issued_at, new.due_at, new.billing_snapshot, new.created_at)
     is distinct from
     (old.id, old.tenant_id, old.subscription_id, old.document_type, old.corrects_invoice_id, old.number,
      old.currency, old.subtotal_minor, old.tax_minor, old.stamp_duty_minor, old.total_minor,
      old.period_start, old.period_end, old.issued_at, old.due_at, old.billing_snapshot, old.created_at) then
    raise exception 'issued invoice % is immutable', old.id using errcode = '23514';
  end if;
  if new.status <> old.status and not (
       (old.status = 'issued' and new.status in ('paid','void','uncollectible'))
    or (old.status = 'uncollectible' and new.status in ('paid','void'))) then
    raise exception 'invoice % cannot go from % to %', old.id, old.status, new.status using errcode = '23514';
  end if;
  if old.pdf_object_key is not null and new.pdf_object_key is distinct from old.pdf_object_key then
    raise exception 'invoice % PDF is already stored', old.id using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger invoices_guard_issued before update on invoices for each row execute function invoices_guard_issued();

create function invoice_lines_guard() returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_status text;
begin
  select status into v_status from invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if v_status is distinct from 'draft' then
    raise exception 'lines of non-draft invoice % are immutable', coalesce(new.invoice_id, old.invoice_id) using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger invoice_lines_guard before insert or update or delete on invoice_lines
  for each row execute function invoice_lines_guard();

create table payments (
  id                   uuid primary key,
  tenant_id            uuid not null,
  invoice_id           uuid not null,
  method               text not null check (method in ('manual_transfer','manual_cash','manual_cheque','gateway')),
  provider             text,
  provider_payment_ref text,
  manual_reference     text,
  amount_minor         bigint not null check (amount_minor > 0),
  currency             char(3) not null,
  status               text not null default 'pending'
                       check (status in ('pending','succeeded','failed','needs_review','refunded','partially_refunded')),
  refunded_minor       bigint not null default 0 check (refunded_minor >= 0),
  received_at          timestamptz,
  succeeded_at         timestamptz,
  failure_reason       text,
  recorded_by_user_id  uuid references users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (tenant_id, id),
  unique (provider, provider_payment_ref),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id),
  check ((method = 'gateway') = (provider is not null and provider_payment_ref is not null)),
  check (method = 'gateway' or (manual_reference is not null and recorded_by_user_id is not null and received_at is not null)),
  check (refunded_minor <= amount_minor),
  check (status not in ('succeeded','refunded','partially_refunded') or succeeded_at is not null)
);
select enable_tenant_rls('payments'); select attach_updated_at('payments');
create unique index payments_manual_ref on payments (tenant_id, method, manual_reference) where manual_reference is not null;
create index payments_pending on payments (created_at) where status = 'pending';
create index payments_invoice on payments (tenant_id, invoice_id);

create table refunds (
  id                  uuid primary key,
  tenant_id           uuid not null,
  payment_id          uuid not null,
  credit_note_id      uuid not null,
  amount_minor        bigint not null check (amount_minor > 0),
  method              text not null check (method in ('provider','manual_transfer','manual_cash')),
  provider_refund_ref text,
  status              text not null default 'pending' check (status in ('pending','succeeded','failed')),
  reason              text not null check (length(reason) >= 5),
  created_by_user_id  uuid not null references users(id),
  completed_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, payment_id) references payments (tenant_id, id),
  foreign key (tenant_id, credit_note_id) references invoices (tenant_id, id)
);
select enable_tenant_rls('refunds'); select attach_updated_at('refunds');

create table payment_events (
  id                  uuid primary key,
  provider            text not null,
  dedupe_key          text not null,
  received_at         timestamptz not null default now(),
  http_method         text not null,
  headers             jsonb not null,
  payload             jsonb,
  provider_ref        text,
  verification        text not null default 'pending' check (verification in ('pending','verified','rejected','unmatched')),
  payment_id          uuid,
  tenant_id           uuid,
  processing_attempts int not null default 0,
  processed_at        timestamptz,
  error               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (provider, dedupe_key)
);
select attach_updated_at('payment_events');
create index payment_events_pending on payment_events (received_at) where processed_at is null;

create table usage_records (
  tenant_id   uuid not null references tenants(id),
  metric      text not null check (metric in ('customers','seats','branches','services','visits','points_earned','wallet_passes')),
  value       int  not null check (value >= 0),
  recorded_on date not null,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, metric, recorded_on)
);
select enable_tenant_rls('usage_records');

-- ── Grants (§5.5 catalog) ──
grant select, insert, update on invoices, payments, refunds, usage_records to lp_app, lp_platform;
grant select, insert on invoice_lines to lp_app, lp_platform;
-- ADR 0012 #3: INSERT as well as S U, because the first document of a year creates its series row (§15.3 SQL).
grant select, insert, update on invoice_number_series to lp_app, lp_platform;
grant select, insert, update on payment_events to lp_app;
grant select on payment_events to lp_platform;

-- ── Resolvers (§5.6): pre-context entry points; ids only ──
grant select (id, tenant_id, invoice_id, provider, provider_payment_ref, status, method, created_at) on payments to lp_resolver;
grant select (tenant_id, status, trial_ends_at, current_period_end, grace_ends_at, cancel_at_period_end) on subscriptions to lp_resolver;
grant select (id, status, status_changed_at) on tenants to lp_resolver;

create function resolve_payment_reference(p_provider text, p_ref text)
returns table (tenant_id uuid, payment_id uuid, invoice_id uuid)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select p.tenant_id, p.id, p.invoice_id from public.payments p
   where p.provider = p_provider and p.provider_payment_ref = p_ref;
$$;

-- Daily lifecycle fan-out (§14.4): tenants with a subscription date inside the horizon, or a tenant
-- status older than p_status_before. The per-tenant job re-checks every condition under locks.
create function tenants_with_billing_due(p_horizon timestamptz, p_status_before timestamptz)
returns setof uuid
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select s.tenant_id from public.subscriptions s
   where s.status in ('trialing','active','past_due','suspended')
     and (s.trial_ends_at <= p_horizon or s.current_period_end <= p_horizon or s.grace_ends_at <= p_horizon)
  union
  select t.id from public.tenants t
   where t.status in ('pending','suspended','cancelled') and t.status_changed_at <= p_status_before;
$$;

-- §15.6 step 5: gateway payments still pending after p_before.
create function pending_gateway_payments(p_before timestamptz)
returns table (tenant_id uuid, payment_id uuid)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select p.tenant_id, p.id from public.payments p
   where p.status = 'pending' and p.method = 'gateway' and p.created_at <= p_before
   order by p.created_at;
$$;

grant create on schema public to lp_resolver;
alter function resolve_payment_reference(text, text) owner to lp_resolver;
alter function tenants_with_billing_due(timestamptz, timestamptz) owner to lp_resolver;
alter function pending_gateway_payments(timestamptz) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function resolve_payment_reference(text, text) from public;
revoke all on function tenants_with_billing_due(timestamptz, timestamptz) from public;
revoke all on function pending_gateway_payments(timestamptz) from public;
grant execute on function resolve_payment_reference(text, text) to lp_app;
grant execute on function tenants_with_billing_due(timestamptz, timestamptz) to lp_app;
grant execute on function pending_gateway_payments(timestamptz) to lp_app;

-- ── Billing settings (data, editable in A-13; real values need DEC-03 and EXT-05) ──
insert into platform_settings (key, value) values
  ('billing.tax_rules', '[{"effectiveFrom":"2026-01-01","vatRateBp":1900,"stampDutyMinor":1000,"rounding":"half_up","confirmed":false,"confirmedBy":null,"confirmedAt":null,"mentions":[]}]'),
  ('billing.seller', '{"legalName":null,"taxIdentifier":null,"address":null,"email":null}'),
  ('billing.bank_details', '{"bankName":null,"accountHolder":null,"rib":null,"iban":null}'),
  ('billing.trial_notice_days', '3'),
  ('billing.renewal_notice_days', '7'),
  ('billing.checkout_due_days', '7'),
  ('billing.gateway_pending_fail_hours', '24'),
  ('lifecycle.pending_timeout_days', '30')
on conflict (key) do nothing;
