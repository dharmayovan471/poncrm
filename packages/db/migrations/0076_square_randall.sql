CREATE TYPE "public"."employee_document_verification_status" AS ENUM('PENDING', 'VERIFIED', 'REJECTED');--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN "verification_status" "employee_document_verification_status" DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN "verified_by" uuid;--> statement-breakpoint
ALTER TABLE "employee_documents" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "permanent_same_as_current" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "permanent_address_line1" varchar(255);--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "permanent_country_id" uuid;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "permanent_state_id" uuid;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "permanent_district_id" uuid;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "permanent_postal_code" varchar(20);--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "weekly_off" varchar(50);--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "aadhaar_number" varchar(20);--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_permanent_country_id_countries_id_fk" FOREIGN KEY ("permanent_country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_permanent_state_id_states_id_fk" FOREIGN KEY ("permanent_state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_permanent_district_id_districts_id_fk" FOREIGN KEY ("permanent_district_id") REFERENCES "public"."districts"("id") ON DELETE no action ON UPDATE no action;