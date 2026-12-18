CREATE TYPE "duty_swap_status" AS ENUM ('pending', 'accepted', 'declined', 'expired');

ALTER TABLE "groups"
ADD COLUMN "cycle_number" integer DEFAULT 1 NOT NULL;

CREATE TABLE "duty_task_completions" (
  "task_id" uuid NOT NULL REFERENCES "duty_tasks"("id") ON DELETE CASCADE,
  "cycle_number" integer NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "points" integer DEFAULT 1 NOT NULL,
  "completed_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "duty_task_completions_task_id_cycle_number_pk" PRIMARY KEY("task_id", "cycle_number")
);

INSERT INTO "duty_task_completions" ("task_id", "cycle_number", "user_id", "points", "completed_at")
SELECT task."id", group_row."cycle_number", task."completed_by", 1, COALESCE(task."completed_at", now())
FROM "duty_tasks" AS task
INNER JOIN "groups" AS group_row ON group_row."id" = task."group_id"
WHERE task."is_completed" = true AND task."completed_by" IS NOT NULL
ON CONFLICT ("task_id", "cycle_number") DO NOTHING;

CREATE INDEX "duty_task_completions_user_idx" ON "duty_task_completions" ("user_id");

CREATE TABLE "duty_swap_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "group_id" uuid NOT NULL REFERENCES "groups"("id") ON DELETE CASCADE,
  "task_id" uuid NOT NULL REFERENCES "duty_tasks"("id") ON DELETE CASCADE,
  "cycle_number" integer NOT NULL,
  "requester_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "target_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" text,
  "status" "duty_swap_status" DEFAULT 'pending' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "responded_at" timestamptz
);

CREATE INDEX "duty_swap_requests_group_cycle_idx" ON "duty_swap_requests" ("group_id", "cycle_number");
CREATE UNIQUE INDEX "duty_swap_pending_task_cycle_idx"
  ON "duty_swap_requests" ("task_id", "cycle_number")
  WHERE "status" = 'pending';
CREATE UNIQUE INDEX "duty_swap_accepted_task_cycle_idx"
  ON "duty_swap_requests" ("task_id", "cycle_number")
  WHERE "status" = 'accepted';
