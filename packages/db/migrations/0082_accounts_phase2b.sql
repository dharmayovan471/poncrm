ALTER TABLE "acc_voucher_lines" ADD COLUMN "bank_date" date;--> statement-breakpoint
-- New system ledgers for tenants whose Accounts were set up before they existed
-- (new tenants get them from the default ledger list).
INSERT INTO "acc_ledgers" ("tenant_id", "code", "name", "group_id", "kind", "system_key", "is_system")
SELECT s."tenant_id", v.code, v.name, g."id", 'GENERAL', v.code, true
FROM "acc_settings" s
CROSS JOIN (VALUES
  ('TDS_PAYABLE', 'TDS Payable', 'DUTIES_TAXES'),
  ('TDS_RECEIVABLE', 'TDS Receivable', 'LOANS_ADVANCES'),
  ('SALARY_PAYABLE', 'Salary Payable', 'CURRENT_LIABILITIES')
) AS v(code, name, group_code)
JOIN "acc_groups" g ON g."tenant_id" = s."tenant_id" AND g."code" = v.group_code
WHERE NOT EXISTS (
  SELECT 1 FROM "acc_ledgers" l
  WHERE l."tenant_id" = s."tenant_id" AND l."system_key" = v.code AND l."deleted_at" IS NULL
)
ON CONFLICT DO NOTHING;
