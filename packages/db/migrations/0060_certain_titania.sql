CREATE TYPE "public"."lop_basis" AS ENUM('CALENDAR_DAYS', 'FIXED_30', 'WORKING_DAYS');--> statement-breakpoint
CREATE TYPE "public"."salary_calculation_type" AS ENUM('FIXED', 'PERCENT_OF_BASIC', 'PERCENT_OF_GROSS', 'PERCENT_OF_CTC', 'STATUTORY', 'VARIABLE');--> statement-breakpoint
CREATE TYPE "public"."salary_revision_reason" AS ENUM('INITIAL', 'INCREMENT', 'PROMOTION', 'REVISION', 'DESIGNATION_CHANGE', 'GRADE_CHANGE', 'TRANSFER', 'CORRECTION');--> statement-breakpoint
CREATE TYPE "public"."salary_structure_status" AS ENUM('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "hr_payroll_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"lop_basis" "lop_basis" DEFAULT 'CALENDAR_DAYS' NOT NULL,
	"payroll_day" integer DEFAULT 1 NOT NULL,
	"net_rounding" numeric(6, 2) DEFAULT '1' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_salary_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"revision_number" varchar(50) NOT NULL,
	"previous_structure_id" uuid,
	"new_structure_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"reason" "salary_revision_reason" NOT NULL,
	"remarks" text,
	"previous_ctc" numeric(14, 2),
	"new_ctc" numeric(14, 2) NOT NULL,
	"movement" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_salary_structure_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"structure_id" uuid NOT NULL,
	"component_id" uuid NOT NULL,
	"component_code" varchar(30) NOT NULL,
	"component_name" varchar(150) NOT NULL,
	"component_type" varchar(20) NOT NULL,
	"calculation_type" "salary_calculation_type" DEFAULT 'FIXED' NOT NULL,
	"percentage" numeric(6, 3),
	"amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"is_employer_contribution" boolean DEFAULT false NOT NULL,
	"part_of_pf_wages" boolean DEFAULT false NOT NULL,
	"part_of_esi_wages" boolean DEFAULT false NOT NULL,
	"pro_rata_on_lop" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_salary_structures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"revision_number" varchar(50),
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" "salary_structure_status" DEFAULT 'DRAFT' NOT NULL,
	"revision_reason" "salary_revision_reason" DEFAULT 'INITIAL' NOT NULL,
	"remarks" text,
	"gross_earnings" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_deductions" numeric(14, 2) DEFAULT '0' NOT NULL,
	"employer_contributions" numeric(14, 2) DEFAULT '0' NOT NULL,
	"net_salary" numeric(14, 2) DEFAULT '0' NOT NULL,
	"ctc" numeric(14, 2) DEFAULT '0' NOT NULL,
	"previous_structure_id" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "is_employer_contribution" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "is_statutory" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "part_of_pf_wages" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "part_of_esi_wages" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "pro_rata_on_lop" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "is_taxable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_components" ADD COLUMN "display_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_payroll_settings" ADD CONSTRAINT "hr_payroll_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_revisions" ADD CONSTRAINT "hr_salary_revisions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_revisions" ADD CONSTRAINT "hr_salary_revisions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_revisions" ADD CONSTRAINT "hr_salary_revisions_previous_structure_id_hr_salary_structures_id_fk" FOREIGN KEY ("previous_structure_id") REFERENCES "public"."hr_salary_structures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_revisions" ADD CONSTRAINT "hr_salary_revisions_new_structure_id_hr_salary_structures_id_fk" FOREIGN KEY ("new_structure_id") REFERENCES "public"."hr_salary_structures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_revisions" ADD CONSTRAINT "hr_salary_revisions_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_structure_items" ADD CONSTRAINT "hr_salary_structure_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_structure_items" ADD CONSTRAINT "hr_salary_structure_items_structure_id_hr_salary_structures_id_fk" FOREIGN KEY ("structure_id") REFERENCES "public"."hr_salary_structures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_structure_items" ADD CONSTRAINT "hr_salary_structure_items_component_id_salary_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."salary_components"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_structures" ADD CONSTRAINT "hr_salary_structures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_structures" ADD CONSTRAINT "hr_salary_structures_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_salary_structures" ADD CONSTRAINT "hr_salary_structures_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_payroll_settings_tenant_idx" ON "hr_payroll_settings" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_salary_revisions_tenant_idx" ON "hr_salary_revisions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_salary_revisions_employee_idx" ON "hr_salary_revisions" USING btree ("tenant_id","employee_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_salary_revisions_number_idx" ON "hr_salary_revisions" USING btree ("tenant_id","revision_number");--> statement-breakpoint
CREATE INDEX "hr_salary_structure_items_tenant_idx" ON "hr_salary_structure_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_salary_structure_items_structure_idx" ON "hr_salary_structure_items" USING btree ("structure_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_salary_structure_items_unique_idx" ON "hr_salary_structure_items" USING btree ("structure_id","component_id");--> statement-breakpoint
CREATE INDEX "hr_salary_structures_tenant_idx" ON "hr_salary_structures" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_salary_structures_employee_idx" ON "hr_salary_structures" USING btree ("tenant_id","employee_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_salary_structures_current_idx" ON "hr_salary_structures" USING btree ("tenant_id","employee_id") WHERE effective_to is null and status = 'ACTIVE' and deleted_at is null;