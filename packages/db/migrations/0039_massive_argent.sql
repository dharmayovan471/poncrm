CREATE TYPE "public"."lead_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "priority" "lead_priority";--> statement-breakpoint
CREATE INDEX "leads_priority_idx" ON "leads" USING btree ("tenant_id","priority");