CREATE TABLE "fasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"goal_hours" real,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_meals" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fasts" ADD CONSTRAINT "fasts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fasts_user_idx" ON "fasts" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fasts_running_uq" ON "fasts" USING btree ("user_id") WHERE "fasts"."ended_at" is null;--> statement-breakpoint
-- The fasts kept in the settings until now (the running one and the last 14) become rows. The settings
-- stay as they were, so going back to an older version loses nothing.
INSERT INTO "fasts" ("user_id", "started_at", "ended_at", "goal_hours")
SELECT u."id", (p ->> 'start')::timestamptz, (p ->> 'end')::timestamptz, NULLIF(u."settings" -> 'fasting' ->> 'goalHours', '')::real
FROM "users" u
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u."settings" -> 'fasting' -> 'past') = 'array' THEN u."settings" -> 'fasting' -> 'past' ELSE '[]'::jsonb END) p
WHERE (p ->> 'start') ~ '^\d{4}-\d{2}-\d{2}T' AND (p ->> 'end') ~ '^\d{4}-\d{2}-\d{2}T' AND (p ->> 'end')::timestamptz > (p ->> 'start')::timestamptz;--> statement-breakpoint
INSERT INTO "fasts" ("user_id", "started_at", "goal_hours")
SELECT u."id", (u."settings" -> 'fasting' ->> 'startedAt')::timestamptz, NULLIF(u."settings" -> 'fasting' ->> 'goalHours', '')::real
FROM "users" u
WHERE (u."settings" -> 'fasting' ->> 'startedAt') ~ '^\d{4}-\d{2}-\d{2}T';
