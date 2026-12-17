-- Role bootstrap for Neon (or any managed Postgres where you are not a superuser). SRS 4.6.13.
--
-- On Neon you cannot create superusers, and the database already exists and is owned by the default
-- role `neondb_owner`. So this variant:
--   * does NOT create ims_owner: the existing owner role (default neondb_owner) plays that part;
--   * creates ims_app and ims_retention as LOGIN roles (CREATE ROLE works for neondb_owner);
--   * does not CREATE DATABASE or \connect: run it connected to the target database, over the
--     DIRECT (non-pooled) host, as the owner role.
--
-- Run by scripts/db/bootstrap-roles.sh (auto-selected for *.neon.tech hosts), or by hand:
--   psql "$DATABASE_OWNER_URL" -v app_password=... -v retention_password=... -f scripts/db/roles.neon.sql
-- Idempotent. The app then connects as ims_app through the POOLED host (-pooler) with sslmode=require.

\set ON_ERROR_STOP on
\ir ../../docker/initdb/lib/require-vars.sql

SELECT current_user AS owner_role, current_database() AS dbname \gset

SELECT format('CREATE ROLE ims_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'app_password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_app') \gexec
SELECT format('CREATE ROLE ims_retention LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'retention_password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_retention') \gexec
SELECT format('ALTER ROLE ims_app PASSWORD %L', :'app_password') \gexec
SELECT format('ALTER ROLE ims_retention PASSWORD %L', :'retention_password') \gexec

\ir ../../docker/initdb/lib/database-setup.sql
