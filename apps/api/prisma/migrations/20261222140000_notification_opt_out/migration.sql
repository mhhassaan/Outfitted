-- Per-user opt-out of non-critical notification types (SRS FR-NTF-017, FR-NTF-023, data model User.notificationPrefs).
-- One trigger covers every code path that writes a notification (services, jobs, importers).
-- A critical type is never skipped. Keep this list equal to CRITICAL_NOTIFICATION_TYPES in
-- apps/api/src/notifications/notification-preferences.ts (a unit test checks it).
CREATE OR REPLACE FUNCTION trg_notification_opt_out() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.type::text = ANY (ARRAY[
    'APPROVAL_NEEDED', 'APPROVAL_REMINDER', 'APPROVAL_OVERRIDDEN', 'ESCALATION',
    'ACCOUNT_SECURITY', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED', 'PASSWORD_RESET_BY_ADMIN',
    'AUDIT_CHAIN_BROKEN', 'JOB_FAILED', 'BACKUP_FAILED', 'ADMIN_CHANGE_PENDING',
    'DISPOSAL_PENDING', 'STOCK_ADJUST_PENDING', 'LOAN_LOST_REVIEW', 'LOSS_REVIEW_HR',
    'CLEARANCE_PENDING', 'REASSIGNMENT_NEEDED', 'SEAT_RECLAIM_NOTICE'
  ]) THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND notification_prefs ->> NEW.type::text = 'false') THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER notifications_opt_out BEFORE INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION trg_notification_opt_out();
