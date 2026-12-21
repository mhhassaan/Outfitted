CREATE TABLE monthly_depreciation (
  month_end date PRIMARY KEY,
  payload jsonb NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_monthly_depreciation_end CHECK (EXTRACT(DAY FROM month_end + 1) = 1)
);
CREATE TRIGGER trg_monthly_depreciation_immutable
  BEFORE UPDATE OR DELETE ON monthly_depreciation
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
REVOKE UPDATE, DELETE ON monthly_depreciation FROM ims_app;
GRANT SELECT, INSERT ON monthly_depreciation TO ims_app;
