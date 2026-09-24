CREATE TYPE "public"."employee_movement_type" AS ENUM('PROMOTION', 'TRANSFER', 'DESIGNATION_CHANGE', 'GRADE_CHANGE', 'DEPARTMENT_CHANGE', 'REPORTING_CHANGE', 'OTHER');--> statement-breakpoint
CREATE TABLE "employee_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_number" varchar(30) NOT NULL,
	"employee_id" uuid NOT NULL,
	"movement_type" "employee_movement_type" NOT NULL,
	"effective_date" date NOT NULL,
	"from_designation_id" uuid,
	"to_designation_id" uuid,
	"from_grade_id" uuid,
	"to_grade_id" uuid,
	"from_department_id" uuid,
	"to_department_id" uuid,
	"from_branch_id" uuid,
	"to_branch_id" uuid,
	"from_reporting_manager_id" uuid,
	"to_reporting_manager_id" uuid,
	"remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_from_designation_id_designations_id_fk" FOREIGN KEY ("from_designation_id") REFERENCES "public"."designations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_to_designation_id_designations_id_fk" FOREIGN KEY ("to_designation_id") REFERENCES "public"."designations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_from_grade_id_grades_id_fk" FOREIGN KEY ("from_grade_id") REFERENCES "public"."grades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_to_grade_id_grades_id_fk" FOREIGN KEY ("to_grade_id") REFERENCES "public"."grades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_from_department_id_departments_id_fk" FOREIGN KEY ("from_department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_to_department_id_departments_id_fk" FOREIGN KEY ("to_department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_from_branch_id_branches_id_fk" FOREIGN KEY ("from_branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_to_branch_id_branches_id_fk" FOREIGN KEY ("to_branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_from_reporting_manager_id_employees_id_fk" FOREIGN KEY ("from_reporting_manager_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_movements" ADD CONSTRAINT "employee_movements_to_reporting_manager_id_employees_id_fk" FOREIGN KEY ("to_reporting_manager_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employee_movements_tenant_id_idx" ON "employee_movements" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "employee_movements_tenant_employee_idx" ON "employee_movements" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employee_movements_tenant_number_idx" ON "employee_movements" USING btree ("tenant_id","document_number");