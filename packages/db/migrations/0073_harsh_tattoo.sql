DROP INDEX "leads_tenant_lead_number_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "leads_tenant_lead_number_idx" ON "leads" USING btree ("tenant_id","lead_number") WHERE deleted_at is null;