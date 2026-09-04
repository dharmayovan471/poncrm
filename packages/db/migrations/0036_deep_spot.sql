CREATE TABLE "financial_years" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" varchar(50) NOT NULL,
	"description" varchar(20) NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "document_number_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"doc_type" varchar(40) NOT NULL,
	"prefix" varchar(20) NOT NULL,
	"include_customer_code" boolean DEFAULT false NOT NULL,
	"include_financial_year" boolean DEFAULT false NOT NULL,
	"separator" varchar(3) DEFAULT '/' NOT NULL,
	"starting_number" integer DEFAULT 1 NOT NULL,
	"number_padding" integer DEFAULT 5 NOT NULL,
	"reset_type" varchar(20) DEFAULT 'CONTINUOUS' NOT NULL,
	"pattern_components" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "number_series_tenant_doc_type_idx";--> statement-breakpoint
ALTER TABLE "number_series" ADD COLUMN "financial_year_id" uuid;--> statement-breakpoint
ALTER TABLE "financial_years" ADD CONSTRAINT "financial_years_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_number_configs" ADD CONSTRAINT "document_number_configs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "financial_years_tenant_current_idx" ON "financial_years" USING btree ("tenant_id") WHERE is_current = true and deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "financial_years_tenant_description_idx" ON "financial_years" USING btree ("tenant_id","description") WHERE deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "document_number_configs_tenant_doc_type_idx" ON "document_number_configs" USING btree ("tenant_id","doc_type");--> statement-breakpoint
ALTER TABLE "number_series" ADD CONSTRAINT "number_series_financial_year_id_financial_years_id_fk" FOREIGN KEY ("financial_year_id") REFERENCES "public"."financial_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "number_series_tenant_doc_type_fy_idx" ON "number_series" USING btree ("tenant_id","doc_type","financial_year_id") WHERE financial_year_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "number_series_tenant_doc_type_continuous_idx" ON "number_series" USING btree ("tenant_id","doc_type") WHERE financial_year_id is null;