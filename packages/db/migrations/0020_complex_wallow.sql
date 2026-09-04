CREATE TYPE "public"."consent_channel" AS ENUM('EMAIL', 'SMS', 'WHATSAPP', 'PHONE', 'POST');--> statement-breakpoint
CREATE TYPE "public"."consent_source" AS ENUM('SIGNUP', 'IMPORT', 'CAMPAIGN_LINK', 'MANUAL', 'REQUEST', 'BOUNCE');--> statement-breakpoint
CREATE TYPE "public"."consent_status" AS ENUM('OPTED_IN', 'OPTED_OUT');--> statement-breakpoint
CREATE TYPE "public"."segment_subject" AS ENUM('LEADS', 'CONTACTS');--> statement-breakpoint
CREATE TABLE "audience_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" varchar(500),
	"subject_type" "segment_subject" DEFAULT 'LEADS' NOT NULL,
	"criteria" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "marketing_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"lead_id" uuid,
	"contact_id" uuid,
	"channel" "consent_channel" NOT NULL,
	"status" "consent_status" NOT NULL,
	"source" "consent_source" DEFAULT 'MANUAL' NOT NULL,
	"reason" varchar(500),
	"ip_address" varchar(64),
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" uuid
);
--> statement-breakpoint
ALTER TABLE "marketing_channels" ADD COLUMN "consent_channel" "consent_channel";--> statement-breakpoint
ALTER TABLE "audience_segments" ADD CONSTRAINT "audience_segments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_consents" ADD CONSTRAINT "marketing_consents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_consents" ADD CONSTRAINT "marketing_consents_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_consents" ADD CONSTRAINT "marketing_consents_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audience_segments_tenant_id_idx" ON "audience_segments" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "audience_segments_tenant_code_idx" ON "audience_segments" USING btree ("tenant_id","code") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "marketing_consents_tenant_id_idx" ON "marketing_consents" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "marketing_consents_lead_idx" ON "marketing_consents" USING btree ("lead_id","channel","recorded_at");--> statement-breakpoint
CREATE INDEX "marketing_consents_contact_idx" ON "marketing_consents" USING btree ("contact_id","channel","recorded_at");