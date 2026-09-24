CREATE TYPE "public"."hr_statutory_type" AS ENUM('PF', 'ESI', 'PT', 'TDS', 'LWF');--> statement-breakpoint
CREATE TYPE "public"."hr_payroll_run_status" AS ENUM('DRAFT', 'CALCULATED', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."hr_payslip_item_kind" AS ENUM('EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION');--> statement-breakpoint
CREATE TABLE "hr_statutory_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"statutory_type" "hr_statutory_type" NOT NULL,
	"state_code" varchar(10),
	"effective_from" date NOT NULL,
	"effective_to" date,
	"employee_rate" numeric(6, 3),
	"employer_rate" numeric(6, 3),
	"wage_ceiling" numeric(12, 2),
	"cap_at_ceiling" boolean DEFAULT true NOT NULL,
	"eligibility_ceiling" numeric(12, 2),
	"slabs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"month_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"standard_deduction" numeric(12, 2),
	"rounding" numeric(6, 2) DEFAULT '1' NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "hr_statutory_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"pf_enabled" boolean DEFAULT false NOT NULL,
	"esi_enabled" boolean DEFAULT false NOT NULL,
	"pt_enabled" boolean DEFAULT false NOT NULL,
	"tds_enabled" boolean DEFAULT false NOT NULL,
	"lwf_enabled" boolean DEFAULT false NOT NULL,
	"default_state_code" varchar(10),
	"pf_establishment_code" varchar(50),
	"esi_establishment_code" varchar(50),
	"tan_number" varchar(20),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_payroll_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" "hr_payroll_run_status" DEFAULT 'DRAFT' NOT NULL,
	"lop_basis" varchar(20),
	"payroll_days" numeric(6, 2),
	"employee_count" integer DEFAULT 0 NOT NULL,
	"gross_earnings" numeric(16, 2) DEFAULT '0' NOT NULL,
	"total_deductions" numeric(16, 2) DEFAULT '0' NOT NULL,
	"employer_contributions" numeric(16, 2) DEFAULT '0' NOT NULL,
	"net_payable" numeric(16, 2) DEFAULT '0' NOT NULL,
	"validation_issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"calculated_by" uuid,
	"calculated_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"paid_by" uuid,
	"paid_at" timestamp with time zone,
	"remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "hr_payslip_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"payslip_id" uuid NOT NULL,
	"component_code" varchar(50) NOT NULL,
	"component_name" varchar(150) NOT NULL,
	"kind" "hr_payslip_item_kind" NOT NULL,
	"full_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"is_statutory" boolean DEFAULT false NOT NULL,
	"calculation_note" varchar(300),
	"display_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_payslips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50),
	"employee_code" varchar(50) NOT NULL,
	"employee_name" varchar(200) NOT NULL,
	"designation" varchar(150),
	"department" varchar(150),
	"joining_date" date,
	"bank_account_number" varchar(60),
	"bank_ifsc" varchar(20),
	"pan" varchar(20),
	"uan" varchar(30),
	"salary_structure_id" uuid,
	"payroll_days" numeric(6, 2) NOT NULL,
	"payable_days" numeric(6, 2) NOT NULL,
	"lop_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"paid_leave_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"unpaid_leave_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"overtime_minutes" integer DEFAULT 0 NOT NULL,
	"gross_earnings" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_deductions" numeric(14, 2) DEFAULT '0' NOT NULL,
	"employer_contributions" numeric(14, 2) DEFAULT '0' NOT NULL,
	"net_pay" numeric(14, 2) DEFAULT '0' NOT NULL,
	"pf_wages" numeric(14, 2) DEFAULT '0' NOT NULL,
	"esi_wages" numeric(14, 2) DEFAULT '0' NOT NULL,
	"remarks" text,
	"is_published" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hr_statutory_rates" ADD CONSTRAINT "hr_statutory_rates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_rates" ADD CONSTRAINT "hr_statutory_rates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_rates" ADD CONSTRAINT "hr_statutory_rates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_settings" ADD CONSTRAINT "hr_statutory_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_settings" ADD CONSTRAINT "hr_statutory_settings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_statutory_settings" ADD CONSTRAINT "hr_statutory_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payroll_runs" ADD CONSTRAINT "hr_payroll_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payroll_runs" ADD CONSTRAINT "hr_payroll_runs_calculated_by_users_id_fk" FOREIGN KEY ("calculated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payroll_runs" ADD CONSTRAINT "hr_payroll_runs_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payroll_runs" ADD CONSTRAINT "hr_payroll_runs_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payroll_runs" ADD CONSTRAINT "hr_payroll_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payroll_runs" ADD CONSTRAINT "hr_payroll_runs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payslip_items" ADD CONSTRAINT "hr_payslip_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payslip_items" ADD CONSTRAINT "hr_payslip_items_payslip_id_hr_payslips_id_fk" FOREIGN KEY ("payslip_id") REFERENCES "public"."hr_payslips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD CONSTRAINT "hr_payslips_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD CONSTRAINT "hr_payslips_payroll_run_id_hr_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."hr_payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD CONSTRAINT "hr_payslips_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD CONSTRAINT "hr_payslips_salary_structure_id_hr_salary_structures_id_fk" FOREIGN KEY ("salary_structure_id") REFERENCES "public"."hr_salary_structures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_statutory_rates_tenant_idx" ON "hr_statutory_rates" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_statutory_rates_lookup_idx" ON "hr_statutory_rates" USING btree ("tenant_id","statutory_type","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_statutory_rates_current_idx" ON "hr_statutory_rates" USING btree ("tenant_id","statutory_type",coalesce(state_code, '')) WHERE effective_to is null and deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_statutory_settings_tenant_idx" ON "hr_statutory_settings" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_payroll_runs_tenant_idx" ON "hr_payroll_runs" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_payroll_runs_status_idx" ON "hr_payroll_runs" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_payroll_runs_number_idx" ON "hr_payroll_runs" USING btree ("tenant_id","document_number");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_payroll_runs_period_idx" ON "hr_payroll_runs" USING btree ("tenant_id","year","month") WHERE status <> 'CANCELLED' and deleted_at is null;--> statement-breakpoint
CREATE INDEX "hr_payslip_items_payslip_idx" ON "hr_payslip_items" USING btree ("payslip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_payslip_items_unique_idx" ON "hr_payslip_items" USING btree ("payslip_id","component_code","kind");--> statement-breakpoint
CREATE INDEX "hr_payslips_tenant_idx" ON "hr_payslips" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_payslips_run_idx" ON "hr_payslips" USING btree ("payroll_run_id");--> statement-breakpoint
CREATE INDEX "hr_payslips_employee_idx" ON "hr_payslips" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_payslips_run_employee_idx" ON "hr_payslips" USING btree ("payroll_run_id","employee_id");