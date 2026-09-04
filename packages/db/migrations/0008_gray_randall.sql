CREATE TYPE "public"."serial_status" AS ENUM('AVAILABLE', 'RESERVED', 'ISSUED', 'RETURNED', 'DAMAGED', 'SCRAPPED');--> statement-breakpoint
CREATE TABLE "batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_number" varchar(50) NOT NULL,
	"product_id" uuid NOT NULL,
	"manufacturing_date" date,
	"expiry_date" date,
	"supplier_id" uuid,
	"grn_id" uuid,
	"warehouse_id" uuid,
	"received_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"available_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "serial_numbers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"serial_number" varchar(100) NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid,
	"supplier_id" uuid,
	"grn_id" uuid,
	"warehouse_id" uuid,
	"status" serial_status DEFAULT 'AVAILABLE' NOT NULL,
	"purchase_date" date,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"remarks" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_grn_id_goods_receipt_notes_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."goods_receipt_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_numbers" ADD CONSTRAINT "serial_numbers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_numbers" ADD CONSTRAINT "serial_numbers_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_numbers" ADD CONSTRAINT "serial_numbers_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_numbers" ADD CONSTRAINT "serial_numbers_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_numbers" ADD CONSTRAINT "serial_numbers_grn_id_goods_receipt_notes_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."goods_receipt_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_numbers" ADD CONSTRAINT "serial_numbers_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batches_tenant_id_idx" ON "batches" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "batches_tenant_product_batch_idx" ON "batches" USING btree ("tenant_id","product_id","batch_number");--> statement-breakpoint
CREATE INDEX "batches_tenant_expiry_idx" ON "batches" USING btree ("tenant_id","expiry_date");--> statement-breakpoint
CREATE INDEX "batches_tenant_product_idx" ON "batches" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "serial_numbers_tenant_id_idx" ON "serial_numbers" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "serial_numbers_tenant_serial_idx" ON "serial_numbers" USING btree ("tenant_id","serial_number");--> statement-breakpoint
CREATE INDEX "serial_numbers_tenant_product_idx" ON "serial_numbers" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "serial_numbers_tenant_status_idx" ON "serial_numbers" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "serial_numbers_tenant_warehouse_idx" ON "serial_numbers" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "serial_numbers_batch_idx" ON "serial_numbers" USING btree ("batch_id");