-- Keep the expiry trigger's setting in sync in the same transaction as a setting change.
-- No API or retention connection receives write privileges on the config table.
CREATE FUNCTION sync_audit_retention_years() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND OLD.key = 'retention.auditYears' AND OLD.category_id IS NULL)
     OR (TG_OP <> 'DELETE' AND NEW.key = 'retention.auditYears' AND NEW.category_id IS NULL) THEN
    UPDATE public.audit_retention_config SET retention_years = COALESCE((
      SELECT value::int FROM public.settings WHERE key = 'retention.auditYears' AND category_id IS NULL
    ), 7) WHERE id;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION sync_audit_retention_years() FROM PUBLIC;
CREATE TRIGGER sync_audit_retention_years
AFTER INSERT OR UPDATE OR DELETE ON settings
FOR EACH ROW EXECUTE FUNCTION sync_audit_retention_years();
UPDATE audit_retention_config SET retention_years = COALESCE((
  SELECT value::int FROM settings WHERE key = 'retention.auditYears' AND category_id IS NULL
), 7) WHERE id;

-- The retention connection can perform only this guarded transition on business data.
-- The caller changes audit actor names directly as ims_retention in the same transaction.
CREATE FUNCTION anonymise_leaver(person_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  pseudonym text;
  years int;
BEGIN
  SELECT COALESCE((
    SELECT value::int FROM public.settings
    WHERE key = 'retention.leaverAnonymiseYears' AND category_id IS NULL
  ), 3) INTO years;
  IF years < 1 THEN
    RAISE EXCEPTION 'Invalid leaver retention period';
  END IF;
  UPDATE public.users
  SET name = 'Former employee ' || employee_code,
      email = CASE WHEN EXISTS (
        SELECT 1 FROM public.users other WHERE other.id <> person_id
        AND other.email = (public.users.employee_code || '@anonymised.invalid')::public.citext
      ) THEN person_id::text || '@anonymised.invalid'
        ELSE employee_code || '@anonymised.invalid'
      END,
      phone = NULL,
      job_title = NULL,
      password_hash = NULL,
      temp_password_issued_at = NULL,
      temp_password_expires_at = NULL,
      temp_password_issued_by_id = NULL,
      desk_location_id = NULL,
      must_change_password = false,
      anonymised_at = now(),
      updated_at = now()
  WHERE id = person_id AND status = 'INACTIVE' AND anonymised_at IS NULL
    AND left_at < (now() AT TIME ZONE 'Asia/Karachi')::date - make_interval(years => years)
  RETURNING name INTO pseudonym;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  DELETE FROM public.refresh_tokens WHERE user_id = person_id;
  DELETE FROM public.password_reset_tokens WHERE user_id = person_id;
  DELETE FROM public.notifications WHERE user_id = person_id;
  RETURN pseudonym;
END;
$$;
REVOKE ALL ON FUNCTION anonymise_leaver(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION anonymise_leaver(uuid) TO ims_retention;
