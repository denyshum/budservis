ALTER TABLE "users" ADD COLUMN "specialties" "system"[] DEFAULT '{}'::"system"[] NOT NULL;
--> statement-breakpoint
-- Preserve recognized legacy labels. Unrecognized entries stay available for manual review.
UPDATE "users"
SET "specialties" = CASE
  WHEN lower(btrim("specialty")) IN ('вода', 'водопостачання') THEN '{water}'::"system"[]
  WHEN lower(btrim("specialty")) IN ('ліфт', 'ліфти') THEN '{lift}'::"system"[]
  WHEN lower(btrim("specialty")) = 'опалення' THEN '{heating}'::"system"[]
  WHEN lower(btrim("specialty")) IN ('електрика', 'світло', 'освітлення', 'електропостачання') THEN '{electricity}'::"system"[]
  WHEN lower(btrim("specialty")) = 'каналізація' THEN '{sewage}'::"system"[]
  WHEN lower(btrim("specialty")) = 'вентиляція' THEN '{ventilation}'::"system"[]
  WHEN "specialty" = '' AND "id" = 2 AND "login" = 'master1' THEN '{water,electricity,lift,ventilation}'::"system"[]
  WHEN "specialty" = '' AND "id" = 3 AND "login" = 'master2' THEN '{lift,ventilation}'::"system"[]
  ELSE '{}'::"system"[]
END
WHERE "role" = 'technician';
