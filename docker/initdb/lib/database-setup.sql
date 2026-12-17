-- Per-database setup shared by 00-roles.sql (self-hosted Postgres) and 00-roles.neon.sql (Neon).
-- Runs connected to the application database, as the role that owns it (or a superuser).
-- Expects the psql variables  dbname  and  owner_role. Idempotent.

-- Nobody but the owner and the two named roles may even connect.
REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO ims_app, ims_retention;

-- The owner role owns the schema, so migrations create every object as the owner and ims_app
-- never owns a table. Some managed services keep the schema owner fixed: tolerate that.
-- (psql variables are not expanded inside DO bodies, hence \gexec; errors are tolerated for this
-- one statement only.)
\set ON_ERROR_STOP off
SELECT format('ALTER SCHEMA public OWNER TO %I', :'owner_role')
 WHERE (SELECT nspowner::regrole::text FROM pg_namespace WHERE nspname = 'public') <> :'owner_role' \gexec
\set ON_ERROR_STOP on
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ims_app, ims_retention;

-- citext (emails) and pg_trgm (fuzzy search). Both are "trusted" extensions in PostgreSQL 13+, so
-- the database owner can create them without superuser rights (also on Neon).
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Every table and sequence the owner creates later is usable by the app. The integrity migration
-- then takes UPDATE, DELETE and TRUNCATE back on the append-only tables (SRS 4.6.13).
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_role" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ims_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_role" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO ims_app;
