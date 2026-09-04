CREATE TABLE "countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(2) NOT NULL,
	"name" varchar(100) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_id" uuid NOT NULL,
	"code" varchar(10),
	"name" varchar(100) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "district" varchar(100);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "country_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "state_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "address_contact_number" varchar(20);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "address_email" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "latitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "longitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "formatted_address" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "place_id" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_address_line1" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_address_line2" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_city" varchar(100);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_district" varchar(100);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_country_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_state_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_postal_code" varchar(20);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_contact_number" varchar(20);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_email" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_latitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_longitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_formatted_address" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "factory_place_id" varchar(255);--> statement-breakpoint
ALTER TABLE "states" ADD CONSTRAINT "states_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "countries_code_idx" ON "countries" USING btree ("code");--> statement-breakpoint
CREATE INDEX "states_country_idx" ON "states" USING btree ("country_id");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_factory_country_id_countries_id_fk" FOREIGN KEY ("factory_country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_factory_state_id_states_id_fk" FOREIGN KEY ("factory_state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;