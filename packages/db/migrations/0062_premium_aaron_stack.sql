CREATE TYPE "public"."hr_day_portion" AS ENUM('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF');--> statement-breakpoint
CREATE TYPE "public"."hr_on_duty_purpose" AS ENUM('CLIENT_VISIT', 'SITE_WORK', 'TRAINING', 'OFFICIAL_TRAVEL', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."hr_request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."overtime_basis" AS ENUM('MULTIPLIER_OF_HOURLY', 'FLAT_PER_HOUR');--> statement-breakpoint
CREATE TABLE "hr_on_duty_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"day_portion" "hr_day_portion" DEFAULT 'FULL_DAY' NOT NULL,
	"purpose" "hr_on_duty_purpose" DEFAULT 'CLIENT_VISIT' NOT NULL,
	"location" varchar(200),
	"reason" text NOT NULL,
	"working_days" numeric(5, 2) DEFAULT '0' NOT NULL,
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
CREATE TABLE "hr_overtime_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"overtime_date" date NOT NULL,
	"attendance_id" uuid,
	"overtime_type_id" uuid NOT NULL,
	"recorded_minutes" integer DEFAULT 0 NOT NULL,
	"claimed_minutes" integer NOT NULL,
	"approved_minutes" integer,
	"rate_basis" varchar(30),
	"rate_multiplier" numeric(6, 2),
	"rate_flat_per_hour" numeric(12, 2),
	"reason" text,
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
CREATE TABLE "hr_permission_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"document_number" varchar(50) NOT NULL,
	"permission_date" date NOT NULL,
	"from_time" varchar(5) NOT NULL,
	"to_time" varchar(5) NOT NULL,
	"minutes" integer NOT NULL,
	"reason" text NOT NULL,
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
ALTER TABLE "hr_attendance" ADD COLUMN "permission_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "overtime_types" ADD COLUMN "calculation_basis" "overtime_basis" DEFAULT 'MULTIPLIER_OF_HOURLY' NOT NULL;--> statement-breakpoint
ALTER TABLE "overtime_types" ADD COLUMN "multiplier" numeric(6, 2) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "overtime_types" ADD COLUMN "flat_rate_per_hour" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "overtime_types" ADD COLUMN "max_minutes_per_day" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "overtime_types" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_payroll_settings" ADD COLUMN "permission_max_minutes_per_request" integer DEFAULT 120 NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_payroll_settings" ADD COLUMN "permission_max_per_month" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_payroll_settings" ADD COLUMN "permission_max_minutes_per_month" integer DEFAULT 240 NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_on_duty_requests" ADD CONSTRAINT "hr_on_duty_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_on_duty_requests" ADD CONSTRAINT "hr_on_duty_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_on_duty_requests" ADD CONSTRAINT "hr_on_duty_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_on_duty_requests" ADD CONSTRAINT "hr_on_duty_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_on_duty_requests" ADD CONSTRAINT "hr_on_duty_requests_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_attendance_id_hr_attendance_id_fk" FOREIGN KEY ("attendance_id") REFERENCES "public"."hr_attendance"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_overtime_type_id_overtime_types_id_fk" FOREIGN KEY ("overtime_type_id") REFERENCES "public"."overtime_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_overtime_claims" ADD CONSTRAINT "hr_overtime_claims_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_permission_requests" ADD CONSTRAINT "hr_permission_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_permission_requests" ADD CONSTRAINT "hr_permission_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_permission_requests" ADD CONSTRAINT "hr_permission_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_permission_requests" ADD CONSTRAINT "hr_permission_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_permission_requests" ADD CONSTRAINT "hr_permission_requests_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_on_duty_tenant_idx" ON "hr_on_duty_requests" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_on_duty_status_idx" ON "hr_on_duty_requests" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_on_duty_employee_idx" ON "hr_on_duty_requests" USING btree ("tenant_id","employee_id","from_date");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_on_duty_number_idx" ON "hr_on_duty_requests" USING btree ("tenant_id","document_number");--> statement-breakpoint
CREATE INDEX "hr_overtime_tenant_idx" ON "hr_overtime_claims" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_overtime_status_idx" ON "hr_overtime_claims" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_overtime_employee_idx" ON "hr_overtime_claims" USING btree ("tenant_id","employee_id","overtime_date");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_overtime_number_idx" ON "hr_overtime_claims" USING btree ("tenant_id","document_number");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_overtime_live_day_idx" ON "hr_overtime_claims" USING btree ("tenant_id","employee_id","overtime_date") WHERE status in ('PENDING', 'APPROVED') and deleted_at is null;--> statement-breakpoint
CREATE INDEX "hr_permission_tenant_idx" ON "hr_permission_requests" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_permission_status_idx" ON "hr_permission_requests" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_permission_employee_idx" ON "hr_permission_requests" USING btree ("tenant_id","employee_id","permission_date");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_permission_number_idx" ON "hr_permission_requests" USING btree ("tenant_id","document_number");--> statement-breakpoint
CREATE UNIQUE INDEX "overtime_types_tenant_default_idx" ON "overtime_types" USING btree ("tenant_id") WHERE is_default = true and deleted_at is null;