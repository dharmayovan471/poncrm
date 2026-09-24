CREATE TYPE "public"."hr_attendance_correction_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."hr_attendance_source" AS ENUM('SYSTEM', 'MANUAL', 'BIOMETRIC', 'MOBILE', 'IMPORT');--> statement-breakpoint
CREATE TYPE "public"."hr_attendance_status" AS ENUM('NOT_MARKED', 'PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'ON_LEAVE', 'ON_OD');--> statement-breakpoint
CREATE TABLE "hr_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"attendance_date" date NOT NULL,
	"shift_id" uuid,
	"shift_code" varchar(50),
	"shift_start_time" varchar(5),
	"shift_end_time" varchar(5),
	"status" "hr_attendance_status" DEFAULT 'NOT_MARKED' NOT NULL,
	"source" "hr_attendance_source" DEFAULT 'SYSTEM' NOT NULL,
	"check_in" timestamp with time zone,
	"check_out" timestamp with time zone,
	"worked_minutes" integer DEFAULT 0 NOT NULL,
	"late_minutes" integer DEFAULT 0 NOT NULL,
	"early_out_minutes" integer DEFAULT 0 NOT NULL,
	"overtime_minutes" integer DEFAULT 0 NOT NULL,
	"payable_days" numeric(4, 2) DEFAULT '0' NOT NULL,
	"remarks" text,
	"is_locked" boolean DEFAULT false NOT NULL,
	"locked_by" uuid,
	"locked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "hr_attendance_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"attendance_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"attendance_date" date NOT NULL,
	"previous_status" "hr_attendance_status" NOT NULL,
	"previous_check_in" timestamp with time zone,
	"previous_check_out" timestamp with time zone,
	"requested_status" "hr_attendance_status" NOT NULL,
	"requested_check_in" timestamp with time zone,
	"requested_check_out" timestamp with time zone,
	"reason" text NOT NULL,
	"status" "hr_attendance_correction_status" DEFAULT 'PENDING' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_attendance_period_locks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"locked_by" uuid,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unlocked_by" uuid,
	"unlocked_at" timestamp with time zone,
	"remarks" text
);
--> statement-breakpoint
CREATE TABLE "hr_shift_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"shift_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "start_time" varchar(5) DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "end_time" varchar(5) DEFAULT '18:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "break_minutes" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "grace_late_minutes" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "grace_early_minutes" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "full_day_minutes" integer DEFAULT 480 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "half_day_minutes" integer DEFAULT 240 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "weekly_off_days" jsonb DEFAULT '[0]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "alternate_off_day" integer;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "alternate_off_weeks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "overtime_after_minutes" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_attendance" ADD CONSTRAINT "hr_attendance_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance" ADD CONSTRAINT "hr_attendance_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance" ADD CONSTRAINT "hr_attendance_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance" ADD CONSTRAINT "hr_attendance_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance" ADD CONSTRAINT "hr_attendance_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance" ADD CONSTRAINT "hr_attendance_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_corrections" ADD CONSTRAINT "hr_attendance_corrections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_corrections" ADD CONSTRAINT "hr_attendance_corrections_attendance_id_hr_attendance_id_fk" FOREIGN KEY ("attendance_id") REFERENCES "public"."hr_attendance"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_corrections" ADD CONSTRAINT "hr_attendance_corrections_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_corrections" ADD CONSTRAINT "hr_attendance_corrections_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_corrections" ADD CONSTRAINT "hr_attendance_corrections_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_corrections" ADD CONSTRAINT "hr_attendance_corrections_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_period_locks" ADD CONSTRAINT "hr_attendance_period_locks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_period_locks" ADD CONSTRAINT "hr_attendance_period_locks_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_attendance_period_locks" ADD CONSTRAINT "hr_attendance_period_locks_unlocked_by_users_id_fk" FOREIGN KEY ("unlocked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_shift_assignments" ADD CONSTRAINT "hr_shift_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_shift_assignments" ADD CONSTRAINT "hr_shift_assignments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_shift_assignments" ADD CONSTRAINT "hr_shift_assignments_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_shift_assignments" ADD CONSTRAINT "hr_shift_assignments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_shift_assignments" ADD CONSTRAINT "hr_shift_assignments_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_attendance_tenant_idx" ON "hr_attendance" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_attendance_date_idx" ON "hr_attendance" USING btree ("tenant_id","attendance_date");--> statement-breakpoint
CREATE INDEX "hr_attendance_employee_idx" ON "hr_attendance" USING btree ("tenant_id","employee_id","attendance_date");--> statement-breakpoint
CREATE INDEX "hr_attendance_status_idx" ON "hr_attendance" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_attendance_day_idx" ON "hr_attendance" USING btree ("tenant_id","employee_id","attendance_date") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "hr_attendance_corrections_tenant_idx" ON "hr_attendance_corrections" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_attendance_corrections_status_idx" ON "hr_attendance_corrections" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "hr_attendance_corrections_employee_idx" ON "hr_attendance_corrections" USING btree ("tenant_id","employee_id","attendance_date");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_attendance_corrections_pending_idx" ON "hr_attendance_corrections" USING btree ("tenant_id","attendance_id") WHERE status = 'PENDING';--> statement-breakpoint
CREATE INDEX "hr_attendance_period_locks_tenant_idx" ON "hr_attendance_period_locks" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_attendance_period_locks_active_idx" ON "hr_attendance_period_locks" USING btree ("tenant_id","period_start","period_end") WHERE unlocked_at is null;--> statement-breakpoint
CREATE INDEX "hr_shift_assignments_tenant_idx" ON "hr_shift_assignments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hr_shift_assignments_employee_idx" ON "hr_shift_assignments" USING btree ("tenant_id","employee_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_shift_assignments_current_idx" ON "hr_shift_assignments" USING btree ("tenant_id","employee_id") WHERE effective_to is null and deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "shifts_tenant_default_idx" ON "shifts" USING btree ("tenant_id") WHERE is_default = true and deleted_at is null;