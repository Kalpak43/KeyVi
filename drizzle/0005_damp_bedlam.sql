ALTER TABLE "messages" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "options" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "storyboard" jsonb;