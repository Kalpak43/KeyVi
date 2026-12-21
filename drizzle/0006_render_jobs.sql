CREATE TABLE "render_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"version_id" integer NOT NULL,
	"project_id" text NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"input_key" text NOT NULL,
	"callback_token_hash" text,
	"resolves" jsonb,
	"report" text,
	"sheet" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "render_jobs_version" UNIQUE("version_id")
);
--> statement-breakpoint
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "render_jobs_state_idx" ON "render_jobs" USING btree ("state","created_at");