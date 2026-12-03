CREATE TYPE "public"."acc_dr_cr" AS ENUM('DR', 'CR');--> statement-breakpoint
CREATE TYPE "public"."acc_expense_status" AS ENUM('PAID', 'UNPAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."acc_ledger_kind" AS ENUM('GENERAL', 'CASH', 'BANK', 'SUPPLIER', 'CUSTOMER');--> statement-breakpoint
CREATE TYPE "public"."acc_nature" AS ENUM('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');--> statement-breakpoint
CREATE TYPE "public"."acc_voucher_status" AS ENUM('POSTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."acc_voucher_type" AS ENUM('PURCHASE', 'SALES', 'PAYMENT', 'RECEIPT', 'DEBIT_NOTE', 'CREDIT_NOTE', 'EXPENSE', 'CONTRA', 'JOURNAL');--> statement-breakpoint
CREATE TABLE "acc_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"expense_number" varchar(40) NOT NULL,
	"expense_date" date NOT NULL,
	"expense_ledger_id" uuid NOT NULL,
	"payee_name" varchar(200),
	"bill_number" varchar(60),
	"bill_date" date,
	"taxable_amount" numeric(16, 2) NOT NULL,
	"gst_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"is_inter_state" boolean DEFAULT false NOT NULL,
	"cgst_amount" numeric(16, 2) DEFAULT '0' NOT NULL,
	"sgst_amount" numeric(16, 2) DEFAULT '0' NOT NULL,
	"igst_amount" numeric(16, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(16, 2) NOT NULL,
	"status" "acc_expense_status" NOT NULL,
	"paid_from_ledger_id" uuid,
	"creditor_ledger_id" uuid,
	"paid_by" varchar(150),
	"remarks" varchar(1000),
	"voucher_id" uuid,
	"payment_voucher_id" uuid,
	"paid_on" date,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acc_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(40) NOT NULL,
	"name" varchar(150) NOT NULL,
	"parent_id" uuid,
	"nature" "acc_nature" NOT NULL,
	"is_direct" boolean DEFAULT false NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acc_ledgers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(40) NOT NULL,
	"name" varchar(200) NOT NULL,
	"group_id" uuid NOT NULL,
	"kind" "acc_ledger_kind" DEFAULT 'GENERAL' NOT NULL,
	"system_key" varchar(40),
	"party_id" uuid,
	"gstin" varchar(20),
	"bank_name" varchar(150),
	"account_number" varchar(50),
	"ifsc" varchar(20),
	"branch" varchar(150),
	"opening_balance" numeric(16, 2) DEFAULT '0' NOT NULL,
	"opening_type" "acc_dr_cr" DEFAULT 'DR' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"notes" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "acc_posting_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"source_type" varchar(40) NOT NULL,
	"source_id" uuid NOT NULL,
	"source_number" varchar(60),
	"source_date" date,
	"message" varchar(1000) NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acc_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"books_start_date" date NOT NULL,
	"default_bank_ledger_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acc_voucher_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"voucher_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"ledger_id" uuid NOT NULL,
	"debit" numeric(16, 2) DEFAULT '0' NOT NULL,
	"credit" numeric(16, 2) DEFAULT '0' NOT NULL,
	"narration" varchar(500)
);
--> statement-breakpoint
CREATE TABLE "acc_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"voucher_type" "acc_voucher_type" NOT NULL,
	"voucher_number" varchar(40) NOT NULL,
	"voucher_date" date NOT NULL,
	"narration" varchar(1000),
	"reference_number" varchar(100),
	"party_ledger_id" uuid,
	"amount" numeric(16, 2) NOT NULL,
	"source_type" varchar(40),
	"source_id" uuid,
	"source_number" varchar(60),
	"status" "acc_voucher_status" DEFAULT 'POSTED' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "acc_expenses" ADD CONSTRAINT "acc_expenses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_expenses" ADD CONSTRAINT "acc_expenses_expense_ledger_id_acc_ledgers_id_fk" FOREIGN KEY ("expense_ledger_id") REFERENCES "public"."acc_ledgers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_expenses" ADD CONSTRAINT "acc_expenses_paid_from_ledger_id_acc_ledgers_id_fk" FOREIGN KEY ("paid_from_ledger_id") REFERENCES "public"."acc_ledgers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_expenses" ADD CONSTRAINT "acc_expenses_creditor_ledger_id_acc_ledgers_id_fk" FOREIGN KEY ("creditor_ledger_id") REFERENCES "public"."acc_ledgers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_expenses" ADD CONSTRAINT "acc_expenses_voucher_id_acc_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."acc_vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_expenses" ADD CONSTRAINT "acc_expenses_payment_voucher_id_acc_vouchers_id_fk" FOREIGN KEY ("payment_voucher_id") REFERENCES "public"."acc_vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_groups" ADD CONSTRAINT "acc_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_groups" ADD CONSTRAINT "acc_groups_parent_id_acc_groups_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."acc_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_ledgers" ADD CONSTRAINT "acc_ledgers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_ledgers" ADD CONSTRAINT "acc_ledgers_group_id_acc_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."acc_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_posting_issues" ADD CONSTRAINT "acc_posting_issues_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_settings" ADD CONSTRAINT "acc_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_voucher_lines" ADD CONSTRAINT "acc_voucher_lines_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_voucher_lines" ADD CONSTRAINT "acc_voucher_lines_voucher_id_acc_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."acc_vouchers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_voucher_lines" ADD CONSTRAINT "acc_voucher_lines_ledger_id_acc_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."acc_ledgers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_vouchers" ADD CONSTRAINT "acc_vouchers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_vouchers" ADD CONSTRAINT "acc_vouchers_party_ledger_id_acc_ledgers_id_fk" FOREIGN KEY ("party_ledger_id") REFERENCES "public"."acc_ledgers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acc_expenses_tenant_date_idx" ON "acc_expenses" USING btree ("tenant_id","expense_date");--> statement-breakpoint
CREATE INDEX "acc_expenses_tenant_status_idx" ON "acc_expenses" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "acc_expenses_tenant_number_idx" ON "acc_expenses" USING btree ("tenant_id","expense_number");--> statement-breakpoint
CREATE INDEX "acc_groups_tenant_idx" ON "acc_groups" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "acc_groups_tenant_code_idx" ON "acc_groups" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "acc_groups_tenant_name_idx" ON "acc_groups" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE INDEX "acc_ledgers_tenant_idx" ON "acc_ledgers" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "acc_ledgers_tenant_group_idx" ON "acc_ledgers" USING btree ("tenant_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "acc_ledgers_tenant_code_idx" ON "acc_ledgers" USING btree ("tenant_id","code") WHERE deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "acc_ledgers_tenant_system_key_idx" ON "acc_ledgers" USING btree ("tenant_id","system_key") WHERE system_key is not null and deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "acc_ledgers_tenant_party_idx" ON "acc_ledgers" USING btree ("tenant_id","kind","party_id") WHERE party_id is not null and deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "acc_posting_issues_source_idx" ON "acc_posting_issues" USING btree ("tenant_id","source_type","source_id");--> statement-breakpoint
CREATE INDEX "acc_voucher_lines_voucher_idx" ON "acc_voucher_lines" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "acc_voucher_lines_tenant_ledger_idx" ON "acc_voucher_lines" USING btree ("tenant_id","ledger_id");--> statement-breakpoint
CREATE INDEX "acc_vouchers_tenant_date_idx" ON "acc_vouchers" USING btree ("tenant_id","voucher_date");--> statement-breakpoint
CREATE INDEX "acc_vouchers_tenant_type_idx" ON "acc_vouchers" USING btree ("tenant_id","voucher_type");--> statement-breakpoint
CREATE UNIQUE INDEX "acc_vouchers_tenant_number_idx" ON "acc_vouchers" USING btree ("tenant_id","voucher_number");--> statement-breakpoint
CREATE UNIQUE INDEX "acc_vouchers_tenant_source_idx" ON "acc_vouchers" USING btree ("tenant_id","source_type","source_id") WHERE source_id is not null and status = 'POSTED';--> statement-breakpoint
INSERT INTO "permissions" ("code", "module", "description") VALUES
  ('ACCOUNTS_VIEW', 'ACCOUNTS', 'View ledgers, vouchers and expenses'),
  ('ACCOUNTS_MASTER_MANAGE', 'ACCOUNTS', 'Manage account groups, ledgers, opening balances and accounts settings'),
  ('EXPENSE_CREATE', 'ACCOUNTS', 'Record expenses and pay unpaid expenses'),
  ('VOUCHER_CANCEL', 'ACCOUNTS', 'Cancel expenses and vouchers'),
  ('ACCOUNTS_REPORT_VIEW', 'ACCOUNTS', 'View day book, ledger, cash/bank book, trial balance and profit & loss')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" = 'TENANT_ADMIN' AND r."tenant_id" IS NULL AND p."module" = 'ACCOUNTS'
  AND NOT EXISTS (SELECT 1 FROM "role_permissions" rp WHERE rp."role_id" = r."id" AND rp."permission_id" = p."id");
