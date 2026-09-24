CREATE TYPE "public"."hr_clearance_status" AS ENUM('PENDING', 'CLEARED', 'BLOCKED');--> statement-breakpoint
CREATE TYPE "public"."hr_exit_status" AS ENUM('INITIATED', 'IN_CLEARANCE', 'CLEARED', 'SETTLED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."hr_fnf_item_source" AS ENUM('SALARY', 'LEAVE_ENCASHMENT', 'REIMBURSEMENT', 'GRATUITY', 'BONUS', 'NOTICE_RECOVERY', 'LOAN_RECOVERY', 'CLEARANCE_RECOVERY', 'STATUTORY', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."hr_fnf_status" AS ENUM('DRAFT', 'APPROVED', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "hr_employee_exits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"exit_type_id" uuid,
	"exit_reason_id" uuid,
	"notice_date" date NOT NULL,
	"last_working_date" date NOT NULL,
	"notice_days_required" integer DEFAULT 0 NOT NULL,
	"notice_days_served" integer DEFAULT 0 NOT NULL,
	"notice_shortfall_waived" boolean DEFAULT false NOT NULL,
	"status" "hr_exit_status" DEFAULT 'INITIATED' NOT NULL,
	"remarks" text,
	"deactivated_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "hr_exit_clearance_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exit_id" uuid NOT NULL,
	"department" varchar(100) NOT NULL,
	"description" varchar(300),
	"status" "hr_clearance_status" DEFAULT 'PENDING' NOT NULL,
	"remarks" text,
	"recovery_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"cleared_by" uuid,
	"cleared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_fnf_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"fnf_id" uuid NOT NULL,
	"source" "hr_fnf_item_source" NOT NULL,
	"is_earning" boolean NOT NULL,
	"label" varchar(150) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"calculation_note" varchar(300),
	"reference_id" uuid,
	"reference_number" varchar(50),
	"display_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_full_and_final" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exit_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"employee_code" varchar(50) NOT NULL,
	"employee_name" varchar(200) NOT NULL,
	"designation" varchar(150),
	"joining_date" date,
	"last_working_date" date NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"payable_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"payroll_days" numeric(6, 2) DEFAULT '0' NOT NULL,
	"leave_encashment_days" numeric(8, 2) DEFAULT '0' NOT NULL,
	"notice_shortfall_days" integer DEFAULT 0 NOT NULL,
	"total_earnings" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_deductions" numeric(14, 2) DEFAULT '0' NOT NULL,
	"net_payable" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" "hr_fnf_status" DEFAULT 'DRAFT' NOT NULL,
	"remarks" text,
	"computed_by" uuid,
	"computed_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"paid_by" uuid,
	"paid_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "hr_employee_exits" ADD CONSTRAINT "hr_employee_exits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_exits" ADD CONSTRAINT "hr_employee_exits_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_exits" ADD CONSTRAINT "hr_employee_exits_exit_type_id_exit_types_id_fk" FOREIGN KEY ("exit_type_id") REFERENCES "public"."exit_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_exits" ADD CONSTRAINT "hr_employee_exits_exit_reason_id_exit_reasons_id_fk" FOREIGN KEY ("exit_reason_id") REFERENCES "public"."exit_reasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_exits" ADD CONSTRAINT "hr_employee_exits_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_employee_exits" ADD CONSTRAINT "hr_employee_exits_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_exit_clearance_items" ADD CONSTRAINT "hr_exit_clearance_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_exit_clearance_items" ADD CONSTRAINT "hr_exit_clearance_items_exit_id_hr_employee_exits_id_fk" FOREIGN KEY ("exit_id") REFERENCES "public"."hr_employee_exits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_exit_clearance_items" ADD CONSTRAINT "hr_exit_clearance_items_cleared_by_users_id_fk" FOREIGN KEY ("cleared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_fnf_items" ADD CONSTRAINT "hr_fnf_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_fnf_items" ADD CONSTRAINT "hr_fnf_items_fnf_id_hr_full_and_final_id_fk" FOREIGN KEY ("fnf_id") REFERENCES "public"."hr_full_and_final"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_exit_id_hr_employee_exits_id_fk" FOREIGN KEY ("exit_id") REFERENCES "public"."hr_employee_exits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_computed_by_users_id_fk" FOREIGN KEY ("computed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_full_and_final" ADD CONSTRAINT "hr_full_and_final_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_employee_exits_tenant_idx" ON "hr_employee_exits" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_employee_exits_status_idx" ON "hr_employee_exits" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_employee_exits_live_idx" ON "hr_employee_exits" USING btree ("tenant_id","employee_id") WHERE status <> 'CANCELLED' and deleted_at is null;--> statement-breakpoint
CREATE INDEX "hr_exit_clearance_exit_idx" ON "hr_exit_clearance_items" USING btree ("exit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_exit_clearance_unique_idx" ON "hr_exit_clearance_items" USING btree ("exit_id","department");--> statement-breakpoint
CREATE INDEX "hr_fnf_items_fnf_idx" ON "hr_fnf_items" USING btree ("fnf_id");--> statement-breakpoint
CREATE INDEX "hr_fnf_tenant_idx" ON "hr_full_and_final" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_fnf_status_idx" ON "hr_full_and_final" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_fnf_employee_idx" ON "hr_full_and_final" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_fnf_number_idx" ON "hr_full_and_final" USING btree ("tenant_id","document_number");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_fnf_exit_idx" ON "hr_full_and_final" USING btree ("exit_id") WHERE status <> 'CANCELLED' and deleted_at is null;