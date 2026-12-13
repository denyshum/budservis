ALTER TABLE "request_drafts" DROP COLUMN "equipment_id";
--> statement-breakpoint
ALTER TABLE "requests" DROP COLUMN "equipment_id";
--> statement-breakpoint
ALTER TABLE "works" DROP COLUMN "equipment_id";
--> statement-breakpoint
DROP TABLE "equipment";
