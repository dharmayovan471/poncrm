CREATE TABLE "acc_bill_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"voucher_id" uuid NOT NULL,
	"bill_voucher_id" uuid NOT NULL,
	"ledger_id" uuid NOT NULL,
	"amount" numeric(16, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "acc_bill_allocations" ADD CONSTRAINT "acc_bill_allocations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_bill_allocations" ADD CONSTRAINT "acc_bill_allocations_voucher_id_acc_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."acc_vouchers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_bill_allocations" ADD CONSTRAINT "acc_bill_allocations_bill_voucher_id_acc_vouchers_id_fk" FOREIGN KEY ("bill_voucher_id") REFERENCES "public"."acc_vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acc_bill_allocations" ADD CONSTRAINT "acc_bill_allocations_ledger_id_acc_ledgers_id_fk" FOREIGN KEY ("ledger_id") REFERENCES "public"."acc_ledgers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "acc_bill_allocations_pair_idx" ON "acc_bill_allocations" USING btree ("voucher_id","bill_voucher_id");--> statement-breakpoint
CREATE INDEX "acc_bill_allocations_bill_idx" ON "acc_bill_allocations" USING btree ("tenant_id","bill_voucher_id");--> statement-breakpoint
CREATE INDEX "acc_bill_allocations_ledger_idx" ON "acc_bill_allocations" USING btree ("tenant_id","ledger_id");--> statement-breakpoint
INSERT INTO "permissions" ("code", "module", "description") VALUES
  ('VOUCHER_CREATE', 'ACCOUNTS', 'Enter payment, receipt, contra, journal, debit note and credit note vouchers')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" = 'TENANT_ADMIN' AND r."tenant_id" IS NULL AND p."code" = 'VOUCHER_CREATE'
  AND NOT EXISTS (SELECT 1 FROM "role_permissions" rp WHERE rp."role_id" = r."id" AND rp."permission_id" = p."id");
