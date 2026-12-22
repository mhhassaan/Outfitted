-- FR-ASG-043: a TRANSFER request can name a receiving location instead of a receiving person.
ALTER TABLE "requests" ADD COLUMN "to_location_id" UUID;
ALTER TABLE "requests" ADD CONSTRAINT "requests_to_location_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ix_requests_to_location_id" ON "requests"("to_location_id");
