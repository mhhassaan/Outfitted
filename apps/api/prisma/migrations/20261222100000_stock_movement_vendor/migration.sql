-- FR-STK-006: a manual receipt records the vendor on the movement itself, not only in the note.
ALTER TABLE "stock_movements" ADD COLUMN "vendor_id" UUID;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ix_stock_movements_vendor_id" ON "stock_movements"("vendor_id");
