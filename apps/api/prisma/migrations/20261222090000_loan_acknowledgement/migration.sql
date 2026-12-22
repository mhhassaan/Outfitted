-- BR-044: the borrower confirms receipt and the condition seen. A reminder goes out after loan.ackReminderDays working days.
ALTER TABLE loans
  ADD COLUMN acknowledged_at timestamptz(6),
  ADD COLUMN condition_seen asset_condition,
  ADD COLUMN ack_reminded_at timestamptz(6);
