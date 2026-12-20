ALTER TABLE maintenance_tickets ADD COLUMN repair_loan_id uuid REFERENCES loans(id) ON DELETE RESTRICT;
ALTER TABLE disposals ADD COLUMN source_assignment_id uuid REFERENCES assignments(id) ON DELETE RESTRICT;
