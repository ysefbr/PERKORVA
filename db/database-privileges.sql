-- Per-database privileges (plan §5.1). Run as a superuser connected to EACH application database,
-- after the database was created with OWNER lp_owner.

revoke all on schema public from public;
grant usage on schema public to lp_app, lp_platform, lp_resolver, lp_maintenance;

-- Functions created by lp_owner are not executable by PUBLIC unless granted explicitly.
alter default privileges for role lp_owner revoke execute on functions from public;
