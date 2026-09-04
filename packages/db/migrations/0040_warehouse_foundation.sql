CREATE TYPE "public"."warehouse_access_mode" AS ENUM('ALL', 'SPECIFIC');--> statement-breakpoint
CREATE TYPE "public"."picking_strategy" AS ENUM('FIFO', 'FEFO', 'NEAREST_BIN', 'FIXED_BIN');--> statement-breakpoint
CREATE TYPE "public"."putaway_strategy" AS ENUM('FIXED_BIN', 'NEAREST_EMPTY', 'ZONE_BY_CATEGORY', 'MANUAL');--> statement-breakpoint
CREATE TYPE "public"."warehouse_type" AS ENUM('RAW_MATERIAL', 'WIP', 'FINISHED_GOODS', 'DISTRIBUTION');--> statement-breakpoint
CREATE TYPE "public"."zone_type" AS ENUM('RECEIVING', 'STORAGE', 'PICKING', 'DISPATCH', 'QUARANTINE', 'DAMAGED');--> statement-breakpoint
CREATE TYPE "public"."warehouse_task_status" AS ENUM('PENDING', 'PARTIAL', 'COMPLETED');--> statement-breakpoint
CREATE TABLE "shelves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rack_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "bin_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"bin_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pick_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"source_doc_type" varchar(30) NOT NULL,
	"source_doc_id" uuid NOT NULL,
	"source_doc_number" varchar(30) NOT NULL,
	"product_id" uuid NOT NULL,
	"requested_quantity" numeric(14, 4) NOT NULL,
	"picked_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"short_picked" boolean DEFAULT false NOT NULL,
	"suggested_bin_id" uuid,
	"actual_bin_id" uuid,
	"batch_number" varchar(50),
	"strategy_used" varchar(30),
	"status" "warehouse_task_status" DEFAULT 'PENDING' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_by" uuid,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "putaway_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"source_doc_type" varchar(30) NOT NULL,
	"source_doc_id" uuid NOT NULL,
	"source_doc_number" varchar(30) NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"suggested_bin_id" uuid,
	"actual_bin_id" uuid,
	"qc_required" boolean DEFAULT false NOT NULL,
	"strategy_used" varchar(30),
	"override_reason" varchar(500),
	"status" "warehouse_task_status" DEFAULT 'PENDING' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_by" uuid,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "warehouse_user_scope" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	CONSTRAINT "warehouse_user_scope_user_id_warehouse_id_pk" PRIMARY KEY("user_id","warehouse_id")
);
--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "business_type" varchar(20) DEFAULT 'TRADING' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "warehouse_access_mode" "warehouse_access_mode" DEFAULT 'ALL' NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "gst_number" varchar(50);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "warehouse_type" "warehouse_type" DEFAULT 'FINISHED_GOODS' NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "bin_tracking_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "default_putaway_strategy" "putaway_strategy" DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "default_picking_strategy" "picking_strategy" DEFAULT 'FIFO' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "qc_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD COLUMN "source_bin_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD COLUMN "destination_bin_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD COLUMN "bin_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD COLUMN "blind_count" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "bins" ADD COLUMN "shelf_id" uuid;--> statement-breakpoint
ALTER TABLE "zones" ADD COLUMN "zone_type" "zone_type" DEFAULT 'STORAGE' NOT NULL;--> statement-breakpoint
ALTER TABLE "shelves" ADD CONSTRAINT "shelves_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelves" ADD CONSTRAINT "shelves_rack_id_racks_id_fk" FOREIGN KEY ("rack_id") REFERENCES "public"."racks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bin_stock" ADD CONSTRAINT "bin_stock_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bin_stock" ADD CONSTRAINT "bin_stock_bin_id_bins_id_fk" FOREIGN KEY ("bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bin_stock" ADD CONSTRAINT "bin_stock_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pick_tasks" ADD CONSTRAINT "pick_tasks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pick_tasks" ADD CONSTRAINT "pick_tasks_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pick_tasks" ADD CONSTRAINT "pick_tasks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pick_tasks" ADD CONSTRAINT "pick_tasks_suggested_bin_id_bins_id_fk" FOREIGN KEY ("suggested_bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pick_tasks" ADD CONSTRAINT "pick_tasks_actual_bin_id_bins_id_fk" FOREIGN KEY ("actual_bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pick_tasks" ADD CONSTRAINT "pick_tasks_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "putaway_tasks" ADD CONSTRAINT "putaway_tasks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "putaway_tasks" ADD CONSTRAINT "putaway_tasks_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "putaway_tasks" ADD CONSTRAINT "putaway_tasks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "putaway_tasks" ADD CONSTRAINT "putaway_tasks_suggested_bin_id_bins_id_fk" FOREIGN KEY ("suggested_bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "putaway_tasks" ADD CONSTRAINT "putaway_tasks_actual_bin_id_bins_id_fk" FOREIGN KEY ("actual_bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "putaway_tasks" ADD CONSTRAINT "putaway_tasks_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_user_scope" ADD CONSTRAINT "warehouse_user_scope_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_user_scope" ADD CONSTRAINT "warehouse_user_scope_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_user_scope" ADD CONSTRAINT "warehouse_user_scope_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shelves_tenant_id_idx" ON "shelves" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "shelves_tenant_rack_idx" ON "shelves" USING btree ("tenant_id","rack_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shelves_rack_code_idx" ON "shelves" USING btree ("tenant_id","rack_id","code") WHERE "shelves"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "bin_stock_tenant_id_idx" ON "bin_stock" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "bin_stock_tenant_bin_idx" ON "bin_stock" USING btree ("tenant_id","bin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bin_stock_bin_product_idx" ON "bin_stock" USING btree ("tenant_id","bin_id","product_id");--> statement-breakpoint
CREATE INDEX "pick_tasks_tenant_id_idx" ON "pick_tasks" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "pick_tasks_tenant_warehouse_idx" ON "pick_tasks" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "pick_tasks_tenant_status_idx" ON "pick_tasks" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "pick_tasks_source_idx" ON "pick_tasks" USING btree ("tenant_id","source_doc_type","source_doc_id");--> statement-breakpoint
CREATE INDEX "putaway_tasks_tenant_id_idx" ON "putaway_tasks" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "putaway_tasks_tenant_warehouse_idx" ON "putaway_tasks" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "putaway_tasks_tenant_status_idx" ON "putaway_tasks" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "putaway_tasks_source_idx" ON "putaway_tasks" USING btree ("tenant_id","source_doc_type","source_doc_id");--> statement-breakpoint
CREATE INDEX "warehouse_user_scope_tenant_idx" ON "warehouse_user_scope" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "warehouse_user_scope_warehouse_idx" ON "warehouse_user_scope" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_source_bin_id_bins_id_fk" FOREIGN KEY ("source_bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_destination_bin_id_bins_id_fk" FOREIGN KEY ("destination_bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_bin_id_bins_id_fk" FOREIGN KEY ("bin_id") REFERENCES "public"."bins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bins" ADD CONSTRAINT "bins_shelf_id_shelves_id_fk" FOREIGN KEY ("shelf_id") REFERENCES "public"."shelves"("id") ON DELETE no action ON UPDATE no action;