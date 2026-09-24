CREATE TABLE "hr_leave_carry_forward_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"from_year" integer NOT NULL,
	"employees_processed" integer DEFAULT 0 NOT NULL,
	"days_carried" numeric(10, 2) DEFAULT '0' NOT NULL,
	"days_lapsed" numeric(10, 2) DEFAULT '0' NOT NULL,
	"run_by" uuid,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hr_leave_carry_forward_runs" ADD CONSTRAINT "hr_leave_carry_forward_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_leave_carry_forward_runs" ADD CONSTRAINT "hr_leave_carry_forward_runs_run_by_users_id_fk" FOREIGN KEY ("run_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_leave_carry_forward_runs_tenant_idx" ON "hr_leave_carry_forward_runs" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_leave_carry_forward_runs_year_idx" ON "hr_leave_carry_forward_runs" USING btree ("tenant_id","from_year");