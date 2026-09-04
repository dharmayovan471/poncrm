CREATE TYPE "public"."bin_status" AS ENUM('AVAILABLE', 'BLOCKED', 'RESERVED', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."bin_type" AS ENUM('STORAGE', 'PICKING', 'BULK', 'RECEIVING', 'DISPATCH', 'QUARANTINE', 'RETURNS');--> statement-breakpoint
CREATE TABLE "bins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rack_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150),
	"location_code" varchar(150) NOT NULL,
	"bin_type" "bin_type" DEFAULT 'STORAGE' NOT NULL,
	"status" "bin_status" DEFAULT 'AVAILABLE' NOT NULL,
	"capacity" numeric(14, 4),
	"capacity_uom" varchar(20),
	"row_position" integer,
	"column_position" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "racks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"rows" integer,
	"columns" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" varchar(500),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "bins" ADD CONSTRAINT "bins_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bins" ADD CONSTRAINT "bins_rack_id_racks_id_fk" FOREIGN KEY ("rack_id") REFERENCES "public"."racks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racks" ADD CONSTRAINT "racks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racks" ADD CONSTRAINT "racks_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zones" ADD CONSTRAINT "zones_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zones" ADD CONSTRAINT "zones_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bins_tenant_id_idx" ON "bins" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "bins_tenant_rack_idx" ON "bins" USING btree ("tenant_id","rack_id");--> statement-breakpoint
CREATE INDEX "bins_tenant_status_idx" ON "bins" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "bins_rack_code_idx" ON "bins" USING btree ("tenant_id","rack_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "bins_tenant_location_code_idx" ON "bins" USING btree ("tenant_id","location_code");--> statement-breakpoint
CREATE INDEX "racks_tenant_id_idx" ON "racks" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "racks_tenant_zone_idx" ON "racks" USING btree ("tenant_id","zone_id");--> statement-breakpoint
CREATE UNIQUE INDEX "racks_zone_code_idx" ON "racks" USING btree ("tenant_id","zone_id","code");--> statement-breakpoint
CREATE INDEX "zones_tenant_id_idx" ON "zones" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "zones_tenant_warehouse_idx" ON "zones" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE UNIQUE INDEX "zones_warehouse_code_idx" ON "zones" USING btree ("tenant_id","warehouse_id","code");