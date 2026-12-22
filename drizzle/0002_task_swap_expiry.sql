ALTER TABLE "duty_swap_requests"
ADD COLUMN "expires_at" timestamptz;

UPDATE "duty_swap_requests"
SET "expires_at" = "created_at" + interval '24 hours'
WHERE "expires_at" IS NULL;

ALTER TABLE "duty_swap_requests"
ALTER COLUMN "expires_at" SET DEFAULT (now() + interval '24 hours'),
ALTER COLUMN "expires_at" SET NOT NULL;

CREATE INDEX "duty_swap_pending_expiry_idx"
ON "duty_swap_requests" ("expires_at")
WHERE "status" = 'pending';
