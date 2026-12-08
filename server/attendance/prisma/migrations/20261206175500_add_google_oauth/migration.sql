ALTER TABLE "accounts"
  ALTER COLUMN "password_hash" DROP NOT NULL,
  ADD COLUMN "google_id" VARCHAR(255);

CREATE UNIQUE INDEX "accounts_google_id_key" ON "accounts"("google_id");
CREATE INDEX "users_email_idx" ON "users"("email");
