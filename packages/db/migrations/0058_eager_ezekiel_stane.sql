CREATE TYPE "public"."document_template_status" AS ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."template_document_type" AS ENUM('PROPOSAL', 'QUOTATION', 'SALE_ORDER', 'INVOICE');--> statement-breakpoint
CREATE TABLE "document_template_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"status" "document_template_status" DEFAULT 'DRAFT' NOT NULL,
	"definition" jsonb NOT NULL,
	"change_note" varchar(300),
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_type" "template_document_type" NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"language" varchar(20) DEFAULT 'en' NOT NULL,
	"status" "document_template_status" DEFAULT 'DRAFT' NOT NULL,
	"published_version_id" uuid,
	"draft_version_id" uuid,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "document_template_versions" ADD CONSTRAINT "document_template_versions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_template_versions" ADD CONSTRAINT "document_template_versions_template_id_document_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."document_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_template_versions_tenant_idx" ON "document_template_versions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "document_template_versions_template_idx" ON "document_template_versions" USING btree ("template_id","version_number");--> statement-breakpoint
CREATE UNIQUE INDEX "document_template_versions_number_idx" ON "document_template_versions" USING btree ("template_id","version_number");--> statement-breakpoint
CREATE INDEX "document_templates_tenant_idx" ON "document_templates" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "document_templates_tenant_type_idx" ON "document_templates" USING btree ("tenant_id","document_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "document_templates_tenant_name_idx" ON "document_templates" USING btree ("tenant_id","document_type","name") WHERE deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "document_templates_default_idx" ON "document_templates" USING btree ("tenant_id","document_type") WHERE is_default = true and deleted_at is null;