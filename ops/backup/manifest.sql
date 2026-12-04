-- Row counts of key tables (plan §26.11), taken just before each dump and recomputed on the restored
-- copy by the restore check. One JSON object; table names are the keys. Run as lp_backup (BYPASSRLS).
select json_build_object(
  'tenants',                (select count(*) from tenants),
  'users',                  (select count(*) from users),
  'tenant_memberships',     (select count(*) from tenant_memberships),
  'services',               (select count(*) from services),
  'customers',              (select count(*) from customers),
  'loyalty_program_versions', (select count(*) from loyalty_program_versions),
  'loyalty_cycles',         (select count(*) from loyalty_cycles),
  'visits',                 (select count(*) from visits),
  'loyalty_ledger_entries', (select count(*) from loyalty_ledger_entries),
  'rewards',                (select count(*) from rewards),
  'invoices',               (select count(*) from invoices),
  'payments',               (select count(*) from payments),
  'audit_logs',             (select count(*) from audit_logs)
);
