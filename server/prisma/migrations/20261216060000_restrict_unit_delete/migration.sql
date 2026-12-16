ALTER TABLE "units"
  DROP CONSTRAINT "units_parent_id_fkey",
  ADD CONSTRAINT "units_parent_id_fkey" FOREIGN KEY ("parent_id")
    REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
