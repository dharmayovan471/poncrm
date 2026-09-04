DROP INDEX "leads_status_idx";--> statement-breakpoint
CREATE INDEX "leads_stage_idx" ON "leads" USING btree ("tenant_id","lead_stage_id");--> statement-breakpoint
CREATE INDEX "leads_source_idx" ON "leads" USING btree ("tenant_id","lead_source_id");--> statement-breakpoint
CREATE INDEX "leads_status_idx" ON "leads" USING btree ("tenant_id","lead_status_id");--> statement-breakpoint
ALTER TABLE "leads" DROP COLUMN "lead_source";--> statement-breakpoint
ALTER TABLE "leads" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "leads" DROP COLUMN "temperature";--> statement-breakpoint
DROP TYPE "public"."lead_status";--> statement-breakpoint
DROP TYPE "public"."lead_temperature";