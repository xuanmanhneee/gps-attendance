CREATE TABLE "course_section_lecturers" (
    "course_section_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_section_lecturers_pkey" PRIMARY KEY ("course_section_id", "user_id")
);

CREATE INDEX "course_section_lecturers_user_id_idx"
ON "course_section_lecturers"("user_id");

ALTER TABLE "course_section_lecturers"
ADD CONSTRAINT "course_section_lecturers_course_section_id_fkey"
FOREIGN KEY ("course_section_id") REFERENCES "course_sections"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "course_section_lecturers"
ADD CONSTRAINT "course_section_lecturers_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "course_section_lecturers" ("course_section_id", "user_id")
SELECT "id", "lecturer_id"
FROM "course_sections"
WHERE "lecturer_id" IS NOT NULL
ON CONFLICT DO NOTHING;
