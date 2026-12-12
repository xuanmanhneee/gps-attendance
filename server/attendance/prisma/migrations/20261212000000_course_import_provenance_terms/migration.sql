ALTER TABLE "courses"
ADD COLUMN "created_by_id" INTEGER;

ALTER TABLE "courses"
ADD CONSTRAINT "courses_created_by_id_fkey"
FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "courses_created_by_id_idx" ON "courses"("created_by_id");

ALTER TABLE "academic_terms"
ADD COLUMN "is_date_range_default" BOOLEAN NOT NULL DEFAULT FALSE;
