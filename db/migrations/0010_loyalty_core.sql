-- 0010_loyalty_core (plan §9.8, file name there: 0008_loyalty_core) — Phase 6.
-- The ledger is the only authoritative record of points; cycle counters are a projection checked at
-- commit. Visits, ledger entries and rewards are never deleted. idempotency_keys exists since 0007.
--
-- One documented change (ADR 0009 #3): recalc_reversal / recalc_rebook entries may carry either sign.
-- The plan's "reversal < 0, rebook > 0" cannot balance a superseded cycle that holds a NEGATIVE
-- adjustment (a correction or a partial refund in the active cycle). The engine sets each entry's sign
-- from its source; reconciliation checks I6.

create table loyalty_recalculations (
  id                  uuid primary key,
  tenant_id           uuid not null,
  customer_id         uuid not null,
  program_id          uuid not null,
  trigger_type        text not null check (trigger_type in ('visit_void')),
  trigger_visit_id    uuid not null,
  actor_membership_id uuid not null,
  cycles_superseded   int  not null check (cycles_superseded >= 1),
  rewards_cancelled   int  not null check (rewards_cancelled >= 0),
  rewards_issued      int  not null check (rewards_issued >= 0),
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('loyalty_recalculations'); select make_append_only('loyalty_recalculations');

create table loyalty_cycles (
  id                             uuid primary key,
  tenant_id                      uuid not null,
  customer_id                    uuid not null,
  program_id                     uuid not null,
  program_version_id             uuid not null,
  sequence_no                    int  not null check (sequence_no >= 1),
  required_points                int  not null check (required_points between 1 and 10000),   -- snapshot
  earned_points                  int  not null default 0 check (earned_points >= 0),            -- PROJECTION
  status                         text not null default 'active' check (status in ('active','completed','superseded')),
  started_at                     timestamptz not null,
  completed_at                   timestamptz,
  superseded_at                  timestamptz,
  superseded_by_recalculation_id uuid,
  replaces_cycle_id              uuid,
  created_at                     timestamptz not null default now(),
  updated_at                     timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, superseded_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, replaces_cycle_id) references loyalty_cycles (tenant_id, id),
  check (status <> 'active'     or (completed_at is null and earned_points < required_points)),
  check (status <> 'completed'  or (completed_at is not null and earned_points = required_points)),
  check ((status = 'superseded') = (superseded_at is not null and superseded_by_recalculation_id is not null)),
  check (status <> 'superseded' or earned_points = 0)
);
select enable_tenant_rls('loyalty_cycles'); select attach_updated_at('loyalty_cycles');
create unique index cycles_one_active on loyalty_cycles (tenant_id, customer_id, program_id) where status = 'active';
create unique index cycles_live_seq   on loyalty_cycles (tenant_id, customer_id, program_id, sequence_no) where status <> 'superseded';
create index cycles_customer          on loyalty_cycles (tenant_id, customer_id, program_id, sequence_no);

create table visits (                                     -- a completed customer interaction confirmed by staff
  id                              uuid primary key,
  tenant_id                       uuid not null,
  customer_id                     uuid not null,
  branch_id                       uuid not null,
  recorded_by_membership_id       uuid not null,
  performed_by_staff_member_id    uuid,
  program_id                      uuid,
  program_version_id              uuid,
  points                          int  not null check (points >= 0),
  points_capped                   boolean not null default false,
  amount_minor                    bigint check (amount_minor >= 0),
  eligible_amount_minor           bigint check (eligible_amount_minor >= 0),
  suggested_eligible_amount_minor bigint check (suggested_eligible_amount_minor >= 0),
  amount_source                   text check (amount_source in ('suggested','entered_no_suggestion','override')),
  amount_override_reason          text check (length(amount_override_reason) between 5 and 300),
  review_flags                    text[] not null default '{}'
                                  check (review_flags <@ array['above_review_threshold','amount_increased',
                                                               'capped','cooldown_overridden']::text[]),
  review_status                   text not null default 'not_required'
                                  check (review_status in ('not_required','pending','accepted','voided')),
  reviewed_by_membership_id       uuid,
  reviewed_at                     timestamptz,
  review_note                     text check (length(review_note) <= 300),
  currency                        char(3),
  source                          text not null check (source in ('qr_scan','manual_search')),
  occurred_at                     timestamptz not null,
  status                          text not null default 'confirmed' check (status in ('confirmed','voided')),
  void_effect                     text check (void_effect in ('no_points','reversed','recalculated','written_off_settled')),
  voided_at                       timestamptz,
  voided_by_membership_id         uuid,
  void_reason                     text check (length(void_reason) between 3 and 500),
  cooldown_overridden             boolean not null default false,
  cooldown_override_reason        text check (length(cooldown_override_reason) between 3 and 500),
  note                            text check (length(note) <= 300),
  created_at                      timestamptz not null default now(),
  updated_at                      timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, recorded_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, performed_by_staff_member_id) references staff_members (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, voided_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, reviewed_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'voided') = (voided_at is not null and voided_by_membership_id is not null
                                and void_reason is not null and void_effect is not null)),
  check (points = 0 or program_version_id is not null),
  check (void_effect <> 'no_points' or points = 0),
  check ((amount_minor is null and eligible_amount_minor is null) or currency is not null),
  check (eligible_amount_minor is null or amount_minor is null or eligible_amount_minor <= amount_minor),
  check ((eligible_amount_minor is null) = (amount_source is null)),
  check ((amount_source = 'suggested') <= coalesce(suggested_eligible_amount_minor = eligible_amount_minor, false)),
  check ((amount_source = 'entered_no_suggestion') <= (suggested_eligible_amount_minor is null)),
  check ((amount_source = 'override') <= (suggested_eligible_amount_minor is not null
                                          and suggested_eligible_amount_minor <> eligible_amount_minor
                                          and amount_override_reason is not null)),
  check (amount_override_reason is null or amount_source = 'override'),
  check ((cardinality(review_flags) = 0) = (review_status = 'not_required')),
  check ((review_status = 'accepted') = (reviewed_by_membership_id is not null and reviewed_at is not null
                                         and review_status <> 'voided')),
  check (cooldown_overridden = (cooldown_override_reason is not null))
);
select enable_tenant_rls('visits'); select attach_updated_at('visits');
create index visits_customer  on visits (tenant_id, customer_id, occurred_at desc);
create index visits_timeline  on visits (tenant_id, occurred_at desc);
create index visits_staff     on visits (tenant_id, recorded_by_membership_id, occurred_at desc);
create index visits_performer on visits (tenant_id, performed_by_staff_member_id, occurred_at desc)
  where performed_by_staff_member_id is not null;
create index visits_branch    on visits (tenant_id, branch_id, occurred_at desc);
create index visits_review    on visits (tenant_id, occurred_at desc) where review_status = 'pending';

-- Visit facts are immutable after insert (I14). Only void and review columns change, enforced twice:
-- the column-level UPDATE grant below and this trigger.
create function visits_guard_immutable() returns trigger language plpgsql as $$
begin
  if (new.customer_id, new.branch_id, new.points, new.points_capped, new.amount_minor, new.eligible_amount_minor,
      new.suggested_eligible_amount_minor, new.amount_source, new.amount_override_reason, new.program_version_id,
      new.occurred_at, new.recorded_by_membership_id, new.performed_by_staff_member_id, new.review_flags)
     is distinct from
     (old.customer_id, old.branch_id, old.points, old.points_capped, old.amount_minor, old.eligible_amount_minor,
      old.suggested_eligible_amount_minor, old.amount_source, old.amount_override_reason, old.program_version_id,
      old.occurred_at, old.recorded_by_membership_id, old.performed_by_staff_member_id, old.review_flags) then
    raise exception 'visit % facts are immutable; void or adjust instead', old.id using errcode = '0A000';
  end if;
  return new;
end $$;
create trigger visits_guard_immutable before update on visits
  for each row execute function visits_guard_immutable();

alter table loyalty_recalculations add foreign key (tenant_id, trigger_visit_id) references visits (tenant_id, id);

create table visit_services (                             -- immutable lines
  tenant_id        uuid not null,
  visit_id         uuid not null,
  service_id       uuid not null,
  quantity         int  not null default 1 check (quantity between 1 and 99),
  unit_price_minor bigint check (unit_price_minor >= 0),
  eligible         boolean not null,
  points           int  not null default 0 check (points >= 0),
  created_at       timestamptz not null default now(),
  primary key (visit_id, service_id),
  foreign key (tenant_id, visit_id)   references visits (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);
select enable_tenant_rls('visit_services'); select make_append_only('visit_services');
create index visit_services_service on visit_services (tenant_id, service_id);

create table loyalty_ledger_entries (                     -- append-only, authoritative
  id                   uuid primary key,
  tenant_id            uuid not null,
  customer_id          uuid not null,
  program_id           uuid not null,
  cycle_id             uuid not null,
  entry_type           text not null check (entry_type in
                         ('visit_earn','visit_reversal','manual_adjustment','recalc_reversal','recalc_rebook')),
  points               int  not null check (points <> 0 and points between -100000 and 100000),
  visit_id             uuid,
  origin_entry_id      uuid,
  source_adjustment_id uuid,
  adjustment_group_id  uuid,
  adjustment_kind      text check (adjustment_kind in ('goodwill','correction','migration','partial_refund')),
  related_visit_id     uuid,
  refund_amount_minor  bigint check (refund_amount_minor >= 1),
  recalculation_id     uuid,
  reason               text check (length(reason) <= 500),
  actor_type           text not null check (actor_type in ('user','system')),
  actor_membership_id  uuid,
  effective_at         timestamptz not null,
  created_at           timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, visit_id) references visits (tenant_id, id),
  foreign key (tenant_id, origin_entry_id) references loyalty_ledger_entries (tenant_id, id),
  foreign key (tenant_id, source_adjustment_id) references loyalty_ledger_entries (tenant_id, id),
  foreign key (tenant_id, recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, related_visit_id) references visits (tenant_id, id),
  check (entry_type <> 'visit_earn'        or (visit_id is not null and points > 0 and origin_entry_id is null and recalculation_id is null)),
  check (entry_type <> 'visit_reversal'    or (visit_id is not null and points < 0 and origin_entry_id is not null)),
  check (entry_type <> 'manual_adjustment' or (visit_id is null and origin_entry_id is null and adjustment_kind is not null
                                               and adjustment_group_id is not null and length(reason) >= 10
                                               and actor_type = 'user' and actor_membership_id is not null)),
  check (entry_type not in ('recalc_reversal','recalc_rebook') or (recalculation_id is not null and origin_entry_id is not null
                                               and (visit_id is not null) <> (source_adjustment_id is not null))),
  check (actor_type <> 'user' or actor_membership_id is not null),
  check ((adjustment_kind = 'partial_refund') = (refund_amount_minor is not null)),
  check (adjustment_kind <> 'partial_refund' or (related_visit_id is not null and points < 0)),
  check (related_visit_id is null or entry_type = 'manual_adjustment')
);
select enable_tenant_rls('loyalty_ledger_entries'); select make_append_only('loyalty_ledger_entries');
-- A visit may earn into several cycles (overflow): one earn entry per (visit, cycle), one reversal per origin.
create unique index ledger_one_earn_per_visit_cycle on loyalty_ledger_entries (visit_id, cycle_id) where entry_type = 'visit_earn';
create unique index ledger_one_reversal_per_origin  on loyalty_ledger_entries (origin_entry_id) where entry_type in ('visit_reversal','recalc_reversal');
create index ledger_cycle         on loyalty_ledger_entries (tenant_id, cycle_id);
create index ledger_visit         on loyalty_ledger_entries (tenant_id, visit_id) where visit_id is not null;
create index ledger_customer      on loyalty_ledger_entries (tenant_id, customer_id, created_at);
create index ledger_related_visit on loyalty_ledger_entries (tenant_id, related_visit_id) where related_visit_id is not null;

create table rewards (
  id                            uuid primary key,
  tenant_id                     uuid not null,
  customer_id                   uuid not null,
  program_id                    uuid not null,
  cycle_id                      uuid not null unique,        -- exactly one reward per cycle
  program_version_id            uuid not null,
  reward_type                   text not null check (reward_type in ('free_service','discount_percent','discount_amount','custom')),
  name                          text not null,
  description                   text,
  service_id                    uuid,
  discount_bp                   int    check (discount_bp between 1 and 10000),
  amount_minor                  bigint check (amount_minor >= 1),
  currency                      char(3),
  status                        text not null default 'available'
                                check (status in ('available','redeemed','expired','cancelled')),
  issued_at                     timestamptz not null,
  expires_at                    timestamptz,
  issued_by_recalculation_id    uuid,
  redeemed_at                   timestamptz,
  redeemed_by_membership_id     uuid,
  redeemed_branch_id            uuid,
  redeemed_value_minor          bigint check (redeemed_value_minor >= 0),
  redemption_note               text check (length(redemption_note) <= 300),
  expired_at                    timestamptz,
  cancelled_at                  timestamptz,
  cancel_kind                   text check (cancel_kind in ('staff','recalculation')),
  cancel_reason                 text check (length(cancel_reason) between 3 and 500),
  cancelled_by_membership_id    uuid,
  cancelled_by_recalculation_id uuid,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id),
  foreign key (tenant_id, redeemed_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, redeemed_branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, cancelled_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, issued_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, cancelled_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  check ((reward_type = 'free_service')     = (service_id is not null)),
  check ((reward_type = 'discount_percent') = (discount_bp is not null)),
  check ((reward_type = 'discount_amount')  = (amount_minor is not null and currency is not null)),
  check (expires_at is null or expires_at > issued_at),
  check ((status = 'redeemed') = (redeemed_at is not null and redeemed_by_membership_id is not null and redeemed_branch_id is not null)),
  check ((status = 'expired')  = (expired_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null and cancel_kind is not null
                                   and cancel_reason is not null and cancelled_by_membership_id is not null)),
  check ((cancel_kind = 'recalculation') = (cancelled_by_recalculation_id is not null))
);
select enable_tenant_rls('rewards'); select attach_updated_at('rewards');
create index rewards_customer on rewards (tenant_id, customer_id, status);
create index rewards_expiring on rewards (tenant_id, expires_at) where status = 'available' and expires_at is not null;
create index rewards_redeemed on rewards (tenant_id, redeemed_at desc) where status = 'redeemed';

-- ── Database-enforced loyalty invariants (§9.8, §11.5) ──

-- The plan's CASE form reads new.cycle_id on loyalty_cycles, which has no such column (runtime 42703);
-- IF/ELSE only touches the field of the firing table (ADR 0009 #4).
create function assert_cycle_balanced() returns trigger language plpgsql as $$
declare v_cycle uuid; v_earned int; v_sum int;
begin
  if tg_table_name = 'loyalty_cycles' then v_cycle := new.id; else v_cycle := new.cycle_id; end if;
  select earned_points into v_earned from loyalty_cycles where tenant_id = new.tenant_id and id = v_cycle;
  select coalesce(sum(points), 0) into v_sum
    from loyalty_ledger_entries where tenant_id = new.tenant_id and cycle_id = v_cycle;
  if v_earned is distinct from v_sum then
    raise exception 'cycle % unbalanced: earned=% ledger=%', v_cycle, v_earned, v_sum using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger cycles_balanced after insert or update of earned_points on loyalty_cycles
  deferrable initially deferred for each row execute function assert_cycle_balanced();
create constraint trigger ledger_balanced after insert on loyalty_ledger_entries
  deferrable initially deferred for each row execute function assert_cycle_balanced();

create function assert_completed_cycle_rewarded() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' and not exists
     (select 1 from rewards r where r.tenant_id = new.tenant_id and r.cycle_id = new.id) then
    raise exception 'completed cycle % has no reward', new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger cycles_rewarded after insert or update of status on loyalty_cycles
  deferrable initially deferred for each row execute function assert_completed_cycle_rewarded();

-- Visit totals equal the sum of their earn entries at commit (catches partial allocation bugs).
create function assert_visit_points_booked() returns trigger language plpgsql as $$
declare v_sum int;
begin
  if new.points > 0 then
    select coalesce(sum(points), 0) into v_sum from loyalty_ledger_entries
     where tenant_id = new.tenant_id and visit_id = new.id and entry_type = 'visit_earn';
    if v_sum <> new.points then
      raise exception 'visit % points % but earn entries %', new.id, new.points, v_sum using errcode = '23514';
    end if;
  end if;
  return null;
end $$;
create constraint trigger visits_points_booked after insert on visits
  deferrable initially deferred for each row execute function assert_visit_points_booked();

-- I9: reward status only leaves 'available'; terminal states never change.
create function rewards_guard_transition() returns trigger language plpgsql as $$
begin
  if old.status <> new.status and old.status <> 'available' then
    raise exception 'reward % is % and cannot become %', old.id, old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
create trigger rewards_guard_transition before update of status on rewards
  for each row execute function rewards_guard_transition();

-- ── Grants (§26.4: lp_platform never writes loyalty tables) ──
grant select, insert on loyalty_recalculations, visit_services, loyalty_ledger_entries to lp_app;
grant select, insert, update on loyalty_cycles, rewards to lp_app;
grant select, insert on visits to lp_app;
grant update (status, void_effect, voided_at, voided_by_membership_id, void_reason,
              review_status, reviewed_by_membership_id, reviewed_at, review_note, updated_at) on visits to lp_app;
grant select on loyalty_recalculations, loyalty_cycles, visits, visit_services, loyalty_ledger_entries, rewards to lp_platform;

-- ── Job fan-out resolvers (§5.6 pattern): tenant ids only, never tenant data ──
grant select (tenant_id, status, expires_at) on rewards to lp_resolver;
grant select (tenant_id, created_at) on loyalty_ledger_entries to lp_resolver;
grant select (tenant_id, updated_at) on visits to lp_resolver;

create function tenants_with_due_rewards(p_at timestamptz) returns setof uuid
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select distinct tenant_id from public.rewards where status = 'available' and expires_at <= p_at;
$$;

create function tenants_with_loyalty_activity(p_since timestamptz) returns setof uuid
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select tenant_id from public.loyalty_ledger_entries where created_at >= p_since
  union
  select tenant_id from public.visits where updated_at >= p_since;
$$;

grant create on schema public to lp_resolver;
alter function tenants_with_due_rewards(timestamptz) owner to lp_resolver;
alter function tenants_with_loyalty_activity(timestamptz) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function tenants_with_due_rewards(timestamptz) from public;
revoke all on function tenants_with_loyalty_activity(timestamptz) from public;
grant execute on function tenants_with_due_rewards(timestamptz) to lp_app;
grant execute on function tenants_with_loyalty_activity(timestamptz) to lp_app;
