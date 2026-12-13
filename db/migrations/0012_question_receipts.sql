ALTER TABLE "request_questions" ADD COLUMN "seen_by" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "request_questions" ADD COLUMN "message_id" integer;--> statement-breakpoint
ALTER TABLE "request_questions" ADD COLUMN "delivered_at" timestamp with time zone;