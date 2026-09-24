CREATE TABLE "hr_statutory_form_applicability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"establishment_type" varchar(150) NOT NULL,
	"act_name" varchar(255) NOT NULL,
	"rule_reference" varchar(150),
	"form_code" varchar(50) NOT NULL,
	"form_name" varchar(200) NOT NULL,
	"report_id" varchar(100),
	"document_type" varchar(50),
	"required_fields_note" text,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "hr_statutory_form_applicability" ADD CONSTRAINT "hr_statutory_form_applicability_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_form_applicability" ADD CONSTRAINT "hr_statutory_form_applicability_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_form_applicability" ADD CONSTRAINT "hr_statutory_form_applicability_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_statutory_form_applicability_tenant_idx" ON "hr_statutory_form_applicability" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_statutory_form_applicability_effective_idx" ON "hr_statutory_form_applicability" USING btree ("tenant_id","effective_from","effective_to");