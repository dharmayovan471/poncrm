ALTER TABLE "leads" ADD COLUMN "gst_number" varchar(15);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "pan_number" varchar(10);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "district" varchar(100);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "postal_code" varchar(20);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "country_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "state_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "latitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "longitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "formatted_address" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "place_id" varchar(255);--> statement-breakpoint
ALTER TABLE "product_requirements" ADD COLUMN "estimated_unit_price" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;