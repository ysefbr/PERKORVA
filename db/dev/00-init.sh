#!/bin/sh
# Local development bootstrap for the Docker Compose database (never used in staging/production).
# Creates the plan's roles with DEV-ONLY passwords and two databases: loyalty (dev) and loyalty_test.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -f /lp-db/roles.sql

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
alter role lp_owner    password 'dev_owner_pw';
alter role lp_app      password 'dev_app_pw';
alter role lp_platform password 'dev_platform_pw';
alter role lp_backup   password 'dev_backup_pw';
create database loyalty      owner lp_owner;
create database loyalty_test owner lp_owner;
SQL

for db in loyalty loyalty_test; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" -f /lp-db/database-privileges.sql
done
