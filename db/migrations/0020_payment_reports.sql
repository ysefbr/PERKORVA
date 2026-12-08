-- 0020_payment_reports (ADR 0022): online payment switch (off until a gateway is chosen, DEC-12).
insert into platform_settings (key, value) values ('billing.gateway_enabled', 'false')
on conflict (key) do nothing;

-- Owner-reported bank transfers ("I've paid"), confirmed or rejected by a billing admin. A report is never a
-- payment: confirming it records the payment through the manual-payment path (ADR 0022).
create table payment_reports (
  id                  uuid primary key,
  tenant_id           uuid not null,
  invoice_id          uuid not null,
  amount_minor        bigint not null check (amount_minor > 0),
  currency            char(3) not null,
  paid_on             date not null,
  reference           text not null check (length(reference) between 3 and 60),
  status              text not null default 'waiting' check (status in ('waiting','confirmed','rejected')),
  reported_by_user_id uuid not null references users(id),
  reported_at         timestamptz not null default now(),
  reviewed_by_user_id uuid references users(id),
  reviewed_at         timestamptz,
  reject_reason       text check (reject_reason is null or length(reject_reason) between 5 and 500),
  payment_id          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id),
  foreign key (tenant_id, payment_id) references payments (tenant_id, id),
  check ((status = 'rejected') = (reject_reason is not null)),
  check ((status = 'confirmed') = (payment_id is not null)),
  check ((status = 'waiting') = (reviewed_at is null)),
  check ((reviewed_at is null) = (reviewed_by_user_id is null))
);
select enable_tenant_rls('payment_reports'); select attach_updated_at('payment_reports');
create unique index payment_reports_one_waiting on payment_reports (invoice_id) where status = 'waiting';
create index payment_reports_invoice on payment_reports (tenant_id, invoice_id, reported_at desc);
create index payment_reports_waiting on payment_reports (reported_at) where status = 'waiting';

-- Owners create reports; the billing team reviews them. Nobody deletes one.
grant select, insert on payment_reports to lp_app;
grant select, update on payment_reports to lp_platform;
