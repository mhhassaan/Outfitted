-- Seed and test reset that never truncates audit_logs through the app role (SRS 4.6.15).
--
-- Runs as the OWNER of the application tables (ims_owner; neondb_owner on Neon), in one transaction,
-- through DATABASE_OWNER_URL. Never as ims_app and never as ims_retention. Use scripts/db/reset.sh,
-- which sets ims.environment from NODE_ENV first:
--   psql "$DATABASE_OWNER_URL" -c "SET ims.environment = 'development'" -f apps/api/db/reset.sql
--
-- Forbidden outside development, test and demo. The owner connection string is also absent from
-- production application servers, so both guards must be defeated.

BEGIN;

DO $$
BEGIN
  -- "ims_owner" in the SRS: whoever owns audit_logs (ims_owner locally, neondb_owner on Neon).
  IF NOT EXISTS (SELECT 1 FROM pg_class
                  WHERE oid = 'public.audit_logs'::regclass AND pg_get_userbyid(relowner) = current_user) THEN
    RAISE EXCEPTION 'reset must run as ims_owner (the owner of the application tables), not %', current_user;
  END IF;
  IF coalesce(current_setting('ims.environment', true), '') NOT IN ('development', 'test', 'demo') THEN
    RAISE EXCEPTION 'reset is forbidden outside development, test and demo';
  END IF;
END $$;

-- Disable every user trigger on the append-only tables (immutability and the chain guard)
ALTER TABLE audit_logs         DISABLE TRIGGER USER;
ALTER TABLE stock_movements    DISABLE TRIGGER USER;
ALTER TABLE asset_history      DISABLE TRIGGER USER;
ALTER TABLE comments           DISABLE TRIGGER USER;
ALTER TABLE asset_transfers    DISABLE TRIGGER USER;
ALTER TABLE year_end_snapshots DISABLE TRIGGER USER;

-- Truncate every application table except Prisma's migration history and the chain bookkeeping
-- (audit_chain_anchor is emptied: its rows describe purged history that no longer exists).
DO $$
DECLARE t text;
BEGIN
  SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') INTO t
  FROM pg_tables
  WHERE schemaname = 'public'
    AND tablename NOT IN ('_prisma_migrations', 'audit_chain_head', 'audit_retention_config');
  EXECUTE 'TRUNCATE ' || t || ' RESTART IDENTITY CASCADE';
END $$;

UPDATE audit_chain_head SET last_sequence = 0, last_hash = repeat('0', 64);

ALTER TABLE audit_logs         ENABLE TRIGGER USER;
ALTER TABLE stock_movements    ENABLE TRIGGER USER;
ALTER TABLE asset_history      ENABLE TRIGGER USER;
ALTER TABLE comments           ENABLE TRIGGER USER;
ALTER TABLE asset_transfers    ENABLE TRIGGER USER;
ALTER TABLE year_end_snapshots ENABLE TRIGGER USER;

COMMIT;
