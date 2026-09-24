ALTER TABLE "opportunities" ADD COLUMN "company_name" varchar(255);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "contact_person" varchar(150);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "email" varchar(255);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "mobile" varchar(20);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "alternate_mobile" varchar(20);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "industry_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "priority" "lead_priority";--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "temperature_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "product_interest" varchar(255);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "address_line1" varchar(255);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "city" varchar(100);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "district" varchar(100);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "state" varchar(100);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "country" varchar(100);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "postal_code" varchar(20);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "country_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "state_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "district_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "latitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "longitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "formatted_address" text;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "place_id" varchar(255);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "gst_number" varchar(15);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "pan_number" varchar(10);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "qualification_notes" text;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_industry_id_industries_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."industries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_temperature_id_lead_temperatures_id_fk" FOREIGN KEY ("temperature_id") REFERENCES "public"."lead_temperatures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE no action ON UPDATE no action;