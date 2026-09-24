CREATE TYPE "public"."hr_leave_ledger_reason" AS ENUM('OPENING', 'CARRY_FORWARD', 'ACCRUAL', 'LEAVE_APPROVED', 'LEAVE_CANCELLED', 'ENCASHMENT', 'ADJUSTMENT', 'LAPSED');--> statement-breakpoint
CREATE TYPE "public"."leave_accrual_method" AS ENUM('ANNUAL_LUMP_SUM', 'MONTHLY_ACCRUAL', 'NONE');--> statement-breakpoint
CREATE TYPE "public"."leave_applicable_gender" AS ENUM('ANY', 'MALE', 'FEMALE');--> statement-breakpoint
CREATE TABLE "hr_leave_accrual_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"employees_credited" integer DEFAULT 0 NOT NULL,
	"days_credited" numeric(10, 2) DEFAULT '0' NOT NULL,
	"run_by" uuid,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_leave_balances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"opening_balance" numeric(8, 2) DEFAULT '0' NOT NULL,
	"accrued" numeric(8, 2) DEFAULT '0' NOT NULL,
	"taken" numeric(8, 2) DEFAULT '0' NOT NULL,
	"encashed" numeric(8, 2) DEFAULT '0' NOT NULL,
	"adjusted" numeric(8, 2) DEFAULT '0' NOT NULL,
	"reserved" numeric(8, 2) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_leave_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"reason" "hr_leave_ledger_reason" NOT NULL,
	"days" numeric(8, 2) NOT NULL,
	"balance_after" numeric(8, 2) NOT NULL,
	"leave_request_id" uuid,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_leave_request_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"leave_request_id" uuid NOT NULL,
	"leave_date" date NOT NULL,
	"day_portion" "hr_day_portion" DEFAULT 'FULL_DAY' NOT NULL,
	"days" numeric(4, 2) NOT NULL,
	"excluded_reason" varchar(100)
);
--> statement-breakpoint
CREATE TABLE "hr_leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"from_portion" "hr_day_portion" DEFAULT 'FULL_DAY' NOT NULL,
	"to_portion" "hr_day_portion" DEFAULT 'FULL_DAY' NOT NULL,
	"total_days" numeric(6, 2) NOT NULL,
	"reason" text NOT NULL,
	"document_id" uuid,
	"balance_at_request" numeric(8, 2),
	"status" "hr_request_status" DEFAULT 'PENDING' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "is_paid" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "accrual_method" "leave_accrual_method" DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "annual_quota" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "accrual_per_month" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "carry_forward_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "max_carry_forward_days" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "encashment_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "allow_half_day" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "max_consecutive_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "min_notice_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "requires_document" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "allow_negative_balance" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "applicable_after_months" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "applicable_gender" "leave_applicable_gender" DEFAULT 'ANY' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "sandwich_weekly_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_leave_accrual_runs" ADD CONSTRAINT "hr_leave_accrual_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_accrual_runs" ADD CONSTRAINT "hr_leave_accrual_runs_run_by_users_id_fk" FOREIGN KEY ("run_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_balances" ADD CONSTRAINT "hr_leave_balances_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_balances" ADD CONSTRAINT "hr_leave_balances_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_balances" ADD CONSTRAINT "hr_leave_balances_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_balances" ADD CONSTRAINT "hr_leave_balances_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_balances" ADD CONSTRAINT "hr_leave_balances_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_ledger" ADD CONSTRAINT "hr_leave_ledger_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_ledger" ADD CONSTRAINT "hr_leave_ledger_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_ledger" ADD CONSTRAINT "hr_leave_ledger_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_ledger" ADD CONSTRAINT "hr_leave_ledger_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_request_days" ADD CONSTRAINT "hr_leave_request_days_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_request_days" ADD CONSTRAINT "hr_leave_request_days_leave_request_id_hr_leave_requests_id_fk" FOREIGN KEY ("leave_request_id") REFERENCES "public"."hr_leave_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_leave_accrual_runs_tenant_idx" ON "hr_leave_accrual_runs" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_leave_accrual_runs_period_idx" ON "hr_leave_accrual_runs" USING btree ("tenant_id","year","month");--> statement-breakpoint
CREATE INDEX "hr_leave_balances_tenant_idx" ON "hr_leave_balances" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_leave_balances_employee_idx" ON "hr_leave_balances" USING btree ("tenant_id","employee_id","year");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_leave_balances_unique_idx" ON "hr_leave_balances" USING btree ("tenant_id","employee_id","leave_type_id","year");--> statement-breakpoint
CREATE INDEX "hr_leave_ledger_tenant_idx" ON "hr_leave_ledger" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_leave_ledger_employee_idx" ON "hr_leave_ledger" USING btree ("tenant_id","employee_id","year");--> statement-breakpoint
CREATE INDEX "hr_leave_ledger_request_idx" ON "hr_leave_ledger" USING btree ("leave_request_id");--> statement-breakpoint
CREATE INDEX "hr_leave_request_days_request_idx" ON "hr_leave_request_days" USING btree ("leave_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_leave_request_days_unique_idx" ON "hr_leave_request_days" USING btree ("leave_request_id","leave_date");--> statement-breakpoint
CREATE INDEX "hr_leave_requests_tenant_idx" ON "hr_leave_requests" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_leave_requests_status_idx" ON "hr_leave_requests" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_leave_requests_employee_idx" ON "hr_leave_requests" USING btree ("tenant_id","employee_id","from_date");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_leave_requests_number_idx" ON "hr_leave_requests" USING btree ("tenant_id","document_number");