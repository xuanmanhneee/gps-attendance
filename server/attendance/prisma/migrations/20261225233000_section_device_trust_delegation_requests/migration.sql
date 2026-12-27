CREATE TYPE "DeviceTrustDelegationRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "device_trust_delegation_requests" (
    "id" SERIAL NOT NULL,
    "section_id" INTEGER NOT NULL,
    "pending_section_id" INTEGER,
    "requester_user_id" INTEGER NOT NULL,
    "status" "DeviceTrustDelegationRequestStatus" NOT NULL DEFAULT 'PENDING',
    "request_note" VARCHAR(500),
    "reviewer_user_id" INTEGER,
    "reviewer_note" VARCHAR(500),
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_trust_delegation_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "device_trust_delegation_requests_pending_section_id_key"
ON "device_trust_delegation_requests"("pending_section_id");

CREATE INDEX "device_trust_delegation_requests_status_created_at_idx"
ON "device_trust_delegation_requests"("status", "created_at");

CREATE INDEX "device_trust_delegation_requests_section_id_created_at_idx"
ON "device_trust_delegation_requests"("section_id", "created_at");

ALTER TABLE "device_trust_delegation_requests"
ADD CONSTRAINT "device_trust_delegation_requests_section_id_fkey"
FOREIGN KEY ("section_id") REFERENCES "course_sections"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "device_trust_delegation_requests"
ADD CONSTRAINT "device_trust_delegation_requests_requester_user_id_fkey"
FOREIGN KEY ("requester_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "device_trust_delegation_requests"
ADD CONSTRAINT "device_trust_delegation_requests_reviewer_user_id_fkey"
FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
