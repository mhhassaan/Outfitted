-- FR-ASG-030, FR-REQ-029: a fulfiller can cancel one line of a request and give a note.
ALTER TABLE "request_lines" ADD COLUMN "cancelled_at" TIMESTAMPTZ(6), ADD COLUMN "cancelled_by_id" UUID, ADD COLUMN "cancel_note" VARCHAR(1000);
ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ix_request_lines_cancelled_by_id" ON "request_lines"("cancelled_by_id");
