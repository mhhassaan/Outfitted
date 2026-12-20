ALTER TABLE purchase_requests ADD COLUMN source_software_license_id uuid REFERENCES software_licenses(id) ON DELETE RESTRICT;
