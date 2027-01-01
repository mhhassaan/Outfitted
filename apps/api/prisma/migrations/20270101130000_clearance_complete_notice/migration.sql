-- HR-12: the "Clearance complete" notice has its own type, so that a person can opt out of it
-- without losing the critical CLEARANCE_PENDING notice.
ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'CLEARANCE_COMPLETE';
