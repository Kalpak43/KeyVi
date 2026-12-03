CREATE TABLE "effects" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"version" integer NOT NULL,
	"description" text NOT NULL,
	"params" jsonb NOT NULL,
	"code" text NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"sample" text NOT NULL,
	"preview_project_id" text,
	"preview_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "effects_name_version" UNIQUE("name","version")
);
--> statement-breakpoint
CREATE INDEX "effects_name_idx" ON "effects" USING btree ("name");