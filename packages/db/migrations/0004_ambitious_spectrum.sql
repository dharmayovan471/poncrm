CREATE TYPE "public"."purchase_return_status" AS ENUM('DRAFT', 'POSTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."return_reason" AS ENUM('DAMAGED', 'DEFECTIVE', 'WRONG_ITEM', 'EXCESS_QUANTITY', 'QUALITY_ISSUE', 'EXPIRED', 'OTHER');--> statement-breakpoint
CREATE TABLE "purchase_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purchase_return_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"grn_item_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"unit_rate" numeric(14, 2) NOT NULL,
	"line_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"batch_number" varchar(50),
	"reason" "return_reason",
	"remarks" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"return_number" varchar(30) NOT NULL,
	"return_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"grn_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"reason" "return_reason" NOT NULL,
	"remarks" text,
	"status" "purchase_return_status" DEFAULT 'DRAFT' NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid,
	"total_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"total_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "tenants" ALTER COLUMN "enabled_modules" SET DEFAULT '["CRM","PURCHASE","INVENTORY"]'::jsonb;--> statement-breakpoint
ALTER TABLE "grn_items" ADD COLUMN "returned_quantity" numeric(14, 4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_purchase_return_id_purchase_returns_id_fk" FOREIGN KEY ("purchase_return_id") REFERENCES "public"."purchase_returns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_grn_item_id_grn_items_id_fk" FOREIGN KEY ("grn_item_id") REFERENCES "public"."grn_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_grn_id_goods_receipt_notes_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."goods_receipt_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_return_items_tenant_id_idx" ON "purchase_return_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "purchase_return_items_return_idx" ON "purchase_return_items" USING btree ("purchase_return_id");--> statement-breakpoint
CREATE INDEX "purchase_return_items_grn_item_idx" ON "purchase_return_items" USING btree ("grn_item_id");--> statement-breakpoint
CREATE INDEX "purchase_return_items_product_idx" ON "purchase_return_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "purchase_returns_tenant_id_idx" ON "purchase_returns" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_returns_tenant_return_number_idx" ON "purchase_returns" USING btree ("tenant_id","return_number");--> statement-breakpoint
CREATE INDEX "purchase_returns_tenant_grn_idx" ON "purchase_returns" USING btree ("tenant_id","grn_id");--> statement-breakpoint
CREATE INDEX "purchase_returns_tenant_supplier_idx" ON "purchase_returns" USING btree ("tenant_id","supplier_id");--> statement-breakpoint
CREATE INDEX "purchase_returns_tenant_status_idx" ON "purchase_returns" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "purchase_returns_tenant_date_idx" ON "purchase_returns" USING btree ("tenant_id","return_date");