-- A single statement so psql reset-only and the reset-and-seed transaction share the same procedure.
-- The caller sets ims.environment from its checked runtime configuration before executing it.
DO $$
DECLARE
  tables_to_clear text;
  actor_fk text;
  on_behalf_of_fk text;
BEGIN
  -- ims_owner locally, neondb_owner on a hosted Neon database.
  IF NOT EXISTS (SELECT 1 FROM pg_class
                  WHERE oid = 'public.audit_logs'::regclass AND pg_get_userbyid(relowner) = current_user) THEN
    RAISE EXCEPTION 'reset must run as ims_owner (the owner of the application tables), not %', current_user;
  END IF;
  IF coalesce(current_setting('ims.environment', true), '') NOT IN ('development', 'test', 'demo') THEN
    RAISE EXCEPTION 'reset is forbidden outside development, test and demo';
  END IF;
  IF NOT pg_try_advisory_xact_lock(12453366, 2) THEN
    RAISE EXCEPTION 'a database reset is already running';
  END IF;

  ALTER TABLE public.audit_logs DISABLE TRIGGER audit_logs_no_update_delete;
  ALTER TABLE public.audit_logs DISABLE TRIGGER audit_logs_chain_guard;
  DELETE FROM public.audit_logs;

  -- PostgreSQL refuses to truncate users even when the referencing audit table is empty.
  -- Restore both foreign keys before commit. Keep the audit TRUNCATE guard on throughout.
  SELECT pg_get_constraintdef(oid) INTO STRICT actor_fk
    FROM pg_constraint WHERE conrelid = 'public.audit_logs'::regclass AND conname = 'audit_logs_actor_id_fkey';
  SELECT pg_get_constraintdef(oid) INTO STRICT on_behalf_of_fk
    FROM pg_constraint WHERE conrelid = 'public.audit_logs'::regclass AND conname = 'audit_logs_on_behalf_of_id_fkey';
  ALTER TABLE public.audit_logs DROP CONSTRAINT audit_logs_actor_id_fkey, DROP CONSTRAINT audit_logs_on_behalf_of_id_fkey;

  ALTER TABLE public.stock_movements    DISABLE TRIGGER USER;
  ALTER TABLE public.asset_history      DISABLE TRIGGER USER;
  ALTER TABLE public.comments           DISABLE TRIGGER USER;
  ALTER TABLE public.asset_transfers    DISABLE TRIGGER USER;
  ALTER TABLE public.year_end_snapshots DISABLE TRIGGER USER;

  SELECT string_agg(format('%I.%I', schemaname, tablename), ', ' ORDER BY tablename) INTO tables_to_clear
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT IN ('_prisma_migrations', 'audit_logs', 'audit_chain_head', 'audit_retention_config');
  EXECUTE 'TRUNCATE ' || tables_to_clear || ' RESTART IDENTITY';

  UPDATE public.audit_chain_head SET last_sequence = 0, last_hash = repeat('0', 64);

  EXECUTE 'ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_actor_id_fkey ' || actor_fk
    || ', ADD CONSTRAINT audit_logs_on_behalf_of_id_fkey ' || on_behalf_of_fk;
  ALTER TABLE public.audit_logs         ENABLE TRIGGER audit_logs_chain_guard;
  ALTER TABLE public.audit_logs         ENABLE TRIGGER audit_logs_no_update_delete;
  ALTER TABLE public.stock_movements    ENABLE TRIGGER USER;
  ALTER TABLE public.asset_history      ENABLE TRIGGER USER;
  ALTER TABLE public.comments           ENABLE TRIGGER USER;
  ALTER TABLE public.asset_transfers    ENABLE TRIGGER USER;
  ALTER TABLE public.year_end_snapshots ENABLE TRIGGER USER;
END $$;
