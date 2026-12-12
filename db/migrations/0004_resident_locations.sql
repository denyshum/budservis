CREATE TABLE "resident_locations" (
	"resident_telegram_id" text PRIMARY KEY NOT NULL,
	"building_id" integer NOT NULL,
	"entrance_id" integer
);
--> statement-breakpoint
ALTER TABLE "resident_locations" ADD CONSTRAINT "resident_locations_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resident_locations" ADD CONSTRAINT "resident_locations_building_id_entrance_id_entrances_building_id_id_fk" FOREIGN KEY ("building_id","entrance_id") REFERENCES "public"."entrances"("building_id","id") ON DELETE no action ON UPDATE no action;