-- FR-REQ-029: the request records who completed it.
ALTER TABLE "requests" ADD COLUMN "completed_by_id" UUID;
ALTER TABLE "requests" ADD CONSTRAINT "requests_completed_by_id_fkey" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ix_requests_completed_by_id" ON "requests"("completed_by_id");
