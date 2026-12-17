-- Role and database bootstrap for a self-hosted PostgreSQL 16 (Docker Compose, VM, CI). SRS 4.6.13, 9.3.
--
-- Run ONCE per server, as a superuser, before the first migration. It is idempotent, so running it
-- again re-syncs passwords and grants. Docker runs it automatically on first start of an empty volume
-- (secrets come from the IMS_*_PASSWORD environment variables); otherwise use scripts/db/bootstrap-roles.sh,
-- which passes the psql variables:
--
--   psql -v owner_password=... -v app_password=... -v retention_password=... \
--        [-v dbname=ims] [-v dev_createdb=true] -f docker/initdb/00-roles.sql
--
-- Roles:   ims_owner      owns the schema and tables; used by migrations and the reset path only
--          ims_app        the API and jobs; no ownership, no DDL, no UPDATE/DELETE on audit tables
--          ims_retention  the audit purge / anonymisation job only
-- Passwords are psql variables and come from the environment, never from the repository.

\set ON_ERROR_STOP on

\if :{?owner_password}
\else
  \getenv owner_password IMS_OWNER_PASSWORD
\endif
\if :{?owner_password}
\else
  \echo 'ERROR: owner_password is not set (psql -v owner_password=... or IMS_OWNER_PASSWORD)'
  \quit
\endif
\ir lib/require-vars.sql

\if :{?dbname}
\else
  \getenv dbname IMS_DB_NAME
\endif
\if :{?dbname}
\else
  \set dbname ims
\endif
-- ims_owner may create databases only in development (the Prisma shadow database for `migrate dev`).
\if :{?dev_createdb}
\else
  \getenv dev_createdb IMS_DEV_CREATEDB
\endif
\if :{?dev_createdb}
\else
  \set dev_createdb false
\endif

SELECT format('CREATE ROLE ims_owner LOGIN NOSUPERUSER NOCREATEROLE PASSWORD %L', :'owner_password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_owner') \gexec
SELECT format('CREATE ROLE ims_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'app_password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_app') \gexec
SELECT format('CREATE ROLE ims_retention LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'retention_password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_retention') \gexec

-- Re-sync passwords and attributes when the roles already existed.
SELECT format('ALTER ROLE ims_owner PASSWORD %L %s', :'owner_password',
              CASE WHEN :'dev_createdb' = 'true' THEN 'CREATEDB' ELSE 'NOCREATEDB' END) \gexec
SELECT format('ALTER ROLE ims_app PASSWORD %L', :'app_password') \gexec
SELECT format('ALTER ROLE ims_retention PASSWORD %L', :'retention_password') \gexec

SELECT format('CREATE DATABASE %I OWNER ims_owner', :'dbname')
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'dbname') \gexec
SELECT format('ALTER DATABASE %I OWNER TO ims_owner', :'dbname') \gexec

\connect :"dbname"
\set owner_role ims_owner
\ir lib/database-setup.sql
