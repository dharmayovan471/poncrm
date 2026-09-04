DROP INDEX "bins_rack_code_idx";--> statement-breakpoint
DROP INDEX "bins_tenant_location_code_idx";--> statement-breakpoint
DROP INDEX "racks_zone_code_idx";--> statement-breakpoint
DROP INDEX "zones_warehouse_code_idx";--> statement-breakpoint
DROP INDEX "currencies_tenant_code_idx";--> statement-breakpoint
DROP INDEX "payment_terms_tenant_code_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "bins_rack_code_idx" ON "bins" USING btree ("tenant_id","rack_id","code") WHERE "bins"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "bins_tenant_location_code_idx" ON "bins" USING btree ("tenant_id","location_code") WHERE "bins"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "racks_zone_code_idx" ON "racks" USING btree ("tenant_id","zone_id","code") WHERE "racks"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "zones_warehouse_code_idx" ON "zones" USING btree ("tenant_id","warehouse_id","code") WHERE "zones"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "currencies_tenant_code_idx" ON "currencies" USING btree ("tenant_id","code") WHERE "currencies"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_terms_tenant_code_idx" ON "payment_terms" USING btree ("tenant_id","code") WHERE "payment_terms"."deleted_at" is null;