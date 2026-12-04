-- Cluster-level roles (plan §5.1). Run ONCE per environment by infrastructure as a superuser,
-- NOT by the application migrator. Passwords are set separately (ALTER ROLE … PASSWORD) from the
-- secret store; they never appear in this repository.
--
--   lp_owner        LOGIN      owns all objects; runs migrations (pre-deploy only)
--   lp_app          LOGIN      api + worker; subject to RLS; never an owner
--   lp_platform     LOGIN      admin-api only; BYPASSRLS
--   lp_resolver     NOLOGIN    owns narrow SECURITY DEFINER lookups; BYPASSRLS
--   lp_maintenance  NOLOGIN    owns retention/purge functions and data backfills; BYPASSRLS
--   lp_backup       LOGIN      logical backups only (pg_dump); reads everything, writes nothing; BYPASSRLS

create role lp_owner       login;
create role lp_app         login;
create role lp_platform    login bypassrls;
create role lp_resolver    nologin bypassrls;
create role lp_maintenance nologin bypassrls;
-- P13 (§27.4): pg_dump must see every row of the forced-RLS tables, so the backup role bypasses RLS;
-- pg_read_all_data (PostgreSQL 14+) gives read access to every table, sequence and schema.
create role lp_backup      login bypassrls;
grant pg_read_all_data to lp_backup;

-- lets migrations ALTER … OWNER TO lp_resolver / SET ROLE lp_maintenance
grant lp_resolver, lp_maintenance to lp_owner;
