CREATE TYPE "public"."hr_loan_interest_method" AS ENUM('NONE', 'FLAT', 'REDUCING');--> statement-breakpoint
CREATE TYPE "public"."hr_loan_kind" AS ENUM('LOAN', 'SALARY_ADVANCE');--> statement-breakpoint
CREATE TYPE "public"."hr_loan_repayment_source" AS ENUM('PAYROLL', 'MANUAL', 'WAIVER', 'SETTLEMENT');--> statement-breakpoint
CREATE TYPE "public"."hr_loan_status" AS ENUM('PENDING', 'APPROVED', 'DISBURSED', 'CLOSED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."hr_reimbursement_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "hr_employee_loans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"kind" "hr_loan_kind" DEFAULT 'LOAN' NOT NULL,
	"principal_amount" numeric(14, 2) NOT NULL,
	"interest_method" "hr_loan_interest_method" DEFAULT 'NONE' NOT NULL,
	"interest_rate" numeric(6, 3) DEFAULT '0' NOT NULL,
	"tenure_months" integer NOT NULL,
	"emi_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_interest" numeric(14, 2) DEFAULT '0' NOT NULL,
	"request_date" date NOT NULL,
	"disbursed_date" date,
	"first_deduction_year" integer,
	"first_deduction_month" integer,
	"outstanding_principal" numeric(14, 2) DEFAULT '0' NOT NULL,
	"outstanding_interest" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_repaid" numeric(14, 2) DEFAULT '0' NOT NULL,
	"purpose" text,
	"status" "hr_loan_status" DEFAULT 'PENDING' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_remarks" text,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "hr_loan_repayments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"loan_id" uuid NOT NULL,
	"source" "hr_loan_repayment_source" DEFAULT 'PAYROLL' NOT NULL,
	"payroll_run_id" uuid,
	"payslip_id" uuid,
	"repayment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"principal_component" numeric(14, 2) DEFAULT '0' NOT NULL,
	"interest_component" numeric(14, 2) DEFAULT '0' NOT NULL,
	"outstanding_after" numeric(14, 2) NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_reimbursement_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"category" varchar(100) NOT NULL,
	"expense_date" date NOT NULL,
	"claimed_amount" numeric(14, 2) NOT NULL,
	"approved_amount" numeric(14, 2),
	"description" text NOT NULL,
	"document_id" uuid,
	"is_taxable" boolean DEFAULT false NOT NULL,
	"status" "hr_reimbursement_status" DEFAULT 'PENDING' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_remarks" text,
	"paid_in_run_id" uuid,
	"paid_in_payslip_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "hr_employee_loans" ADD CONSTRAINT "hr_employee_loans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_loans" ADD CONSTRAINT "hr_employee_loans_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_loans" ADD CONSTRAINT "hr_employee_loans_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_loans" ADD CONSTRAINT "hr_employee_loans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_loans" ADD CONSTRAINT "hr_employee_loans_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_loan_repayments" ADD CONSTRAINT "hr_loan_repayments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_loan_repayments" ADD CONSTRAINT "hr_loan_repayments_loan_id_hr_employee_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."hr_employee_loans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_loan_repayments" ADD CONSTRAINT "hr_loan_repayments_payroll_run_id_hr_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."hr_payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_loan_repayments" ADD CONSTRAINT "hr_loan_repayments_payslip_id_hr_payslips_id_fk" FOREIGN KEY ("payslip_id") REFERENCES "public"."hr_payslips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_loan_repayments" ADD CONSTRAINT "hr_loan_repayments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_paid_in_run_id_hr_payroll_runs_id_fk" FOREIGN KEY ("paid_in_run_id") REFERENCES "public"."hr_payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_paid_in_payslip_id_hr_payslips_id_fk" FOREIGN KEY ("paid_in_payslip_id") REFERENCES "public"."hr_payslips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_reimbursement_claims" ADD CONSTRAINT "hr_reimbursement_claims_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_employee_loans_tenant_idx" ON "hr_employee_loans" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_employee_loans_status_idx" ON "hr_employee_loans" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_employee_loans_employee_idx" ON "hr_employee_loans" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_employee_loans_number_idx" ON "hr_employee_loans" USING btree ("tenant_id","document_number");--> statement-breakpoint
CREATE INDEX "hr_loan_repayments_tenant_idx" ON "hr_loan_repayments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_loan_repayments_loan_idx" ON "hr_loan_repayments" USING btree ("loan_id","repayment_date");--> statement-breakpoint
CREATE INDEX "hr_loan_repayments_run_idx" ON "hr_loan_repayments" USING btree ("payroll_run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_loan_repayments_run_loan_idx" ON "hr_loan_repayments" USING btree ("loan_id","payroll_run_id") WHERE payroll_run_id is not null;--> statement-breakpoint
CREATE INDEX "hr_reimbursement_tenant_idx" ON "hr_reimbursement_claims" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_reimbursement_status_idx" ON "hr_reimbursement_claims" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_reimbursement_employee_idx" ON "hr_reimbursement_claims" USING btree ("tenant_id","employee_id","expense_date");--> statement-breakpoint
CREATE INDEX "hr_reimbursement_run_idx" ON "hr_reimbursement_claims" USING btree ("paid_in_run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_reimbursement_number_idx" ON "hr_reimbursement_claims" USING btree ("tenant_id","document_number");