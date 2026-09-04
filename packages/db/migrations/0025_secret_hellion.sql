CREATE TYPE "public"."bank_account_type" AS ENUM('SAVINGS', 'CURRENT', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."contact_role" AS ENUM('GENERAL', 'COMMERCIAL', 'TECHNICAL');--> statement-breakpoint
CREATE TYPE "public"."preferred_contact_method" AS ENUM('PHONE', 'EMAIL', 'WHATSAPP');--> statement-breakpoint
CREATE TABLE "customer_bank_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"bank_name" varchar(150) NOT NULL,
	"branch" varchar(150),
	"account_name" varchar(150),
	"account_number" varchar(50) NOT NULL,
	"ifsc" varchar(20),
	"swift" varchar(20),
	"account_type" "bank_account_type" DEFAULT 'CURRENT' NOT NULL,
	"upi" varchar(100),
	"is_primary" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "contacts_customer_primary_idx";--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "lead_id" uuid;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "contact_role" "contact_role" DEFAULT 'GENERAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "whatsapp_number" varchar(20);--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "preferred_contact_method" "preferred_contact_method";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "legal_name" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "trade_name" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "short_code" varchar(20);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "gst_number" varchar(15);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "pan_number" varchar(10);--> statement-breakpoint
ALTER TABLE "customer_bank_details" ADD CONSTRAINT "customer_bank_details_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_bank_details" ADD CONSTRAINT "customer_bank_details_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_bank_details_tenant_customer_idx" ON "customer_bank_details" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_bank_details_primary_idx" ON "customer_bank_details" USING btree ("customer_id") WHERE is_primary = true and deleted_at is null;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contacts_lead_idx" ON "contacts" USING btree ("tenant_id","lead_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_lead_primary_idx" ON "contacts" USING btree ("lead_id") WHERE is_primary = true and deleted_at is null and lead_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_tenant_short_code_idx" ON "customers" USING btree ("tenant_id","short_code") WHERE short_code is not null and deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_customer_primary_idx" ON "contacts" USING btree ("customer_id") WHERE is_primary = true and deleted_at is null and customer_id is not null;