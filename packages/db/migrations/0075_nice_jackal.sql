ALTER TABLE "hr_payslips" ADD COLUMN "father_name" varchar(200);--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD COLUMN "bank_name" varchar(150);--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD COLUMN "esi_number" varchar(30);--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD COLUMN "week_off_days" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_payslips" ADD COLUMN "fh_nh_days" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "father_name" varchar(200);