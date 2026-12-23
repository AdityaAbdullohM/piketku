ALTER TABLE "groups"
ADD COLUMN "cycle_interval" text DEFAULT 'manual' NOT NULL,
ADD COLUMN "next_cycle_at" timestamptz;

ALTER TABLE "duty_tasks"
ADD COLUMN "due_at" timestamptz,
ADD COLUMN "proof_url" text,
ADD COLUMN "proof_note" text;

CREATE TYPE "app_notification_type" AS ENUM (
  'swap_request',
  'swap_response',
  'task_reminder',
  'cycle_reset',
  'task_completed'
);

CREATE TABLE "app_notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "group_id" uuid REFERENCES "groups"("id") ON DELETE CASCADE,
  "type" "app_notification_type" NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "link" text,
  "read_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX "app_notifications_user_created_idx"
ON "app_notifications" ("user_id", "created_at");
