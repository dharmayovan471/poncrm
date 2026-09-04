CREATE TYPE "public"."supplier_status" AS ENUM('ACTIVE', 'INACTIVE', 'BLOCKED');--> statement-breakpoint
CREATE TYPE "public"."product_type" AS ENUM('GOODS', 'SERVICE', 'RAW_MATERIAL', 'CONSUMABLE', 'ASSET');--> statement-breakpoint
CREATE TYPE "public"."approval_decision" AS ENUM('APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."po_status" AS ENUM('DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."grn_status" AS ENUM('DRAFT', 'POSTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."stock_txn_type" AS ENUM('OPENING_STOCK', 'PURCHASE_RECEIPT', 'PURCHASE_RETURN', 'SALES_ISSUE', 'SALES_RETURN', 'STOCK_TRANSFER_IN', 'STOCK_TRANSFER_OUT', 'STOCK_ADJUSTMENT', 'STOCK_CONSUMPTION', 'STOCK_DAMAGE');--> statement-breakpoint
CREATE TABLE "number_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"doc_type" varchar(40) NOT NULL,
	"prefix" varchar(10) NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL,
	"padding" integer DEFAULT 5 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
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
CREATE TABLE "supplier_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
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
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"supplier_code" varchar(30) NOT NULL,
	"supplier_name" varchar(200) NOT NULL,
	"supplier_type_id" uuid,
	"supplier_category_id" uuid,
	"contact_person" varchar(150),
	"email" varchar(255),
	"mobile" varchar(20),
	"alternate_mobile" varchar(20),
	"website" varchar(255),
	"address_line1" varchar(255),
	"address_line2" varchar(255),
	"country" varchar(100),
	"state" varchar(100),
	"city" varchar(100),
	"postal_code" varchar(20),
	"gst_number" varchar(30),
	"pan_number" varchar(30),
	"tax_category" varchar(50),
	"currency" varchar(3) DEFAULT 'INR',
	"payment_terms" varchar(50),
	"credit_days" integer DEFAULT 0,
	"credit_limit" numeric(14, 2) DEFAULT '0',
	"price_list" varchar(100),
	"bank_name" varchar(150),
	"bank_account_number" varchar(50),
	"bank_ifsc_swift" varchar(30),
	"bank_branch" varchar(150),
	"status" "supplier_status" DEFAULT 'ACTIVE' NOT NULL,
	"remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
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
CREATE TABLE "product_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"parent_id" uuid,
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
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_code" varchar(30) NOT NULL,
	"sku" varchar(50) NOT NULL,
	"product_name" varchar(200) NOT NULL,
	"product_category_id" uuid,
	"sub_category_id" uuid,
	"brand_id" uuid,
	"product_type" "product_type" DEFAULT 'GOODS' NOT NULL,
	"description" text,
	"uom_id" uuid,
	"purchase_uom_id" uuid,
	"sales_uom_id" uuid,
	"conversion_factor" numeric(14, 4) DEFAULT '1' NOT NULL,
	"tax_group_id" uuid,
	"hsn_sac_code" varchar(20),
	"barcode" varchar(50),
	"image_url" varchar(500),
	"minimum_stock" numeric(14, 4) DEFAULT '0' NOT NULL,
	"maximum_stock" numeric(14, 4),
	"reorder_level" numeric(14, 4) DEFAULT '0' NOT NULL,
	"reorder_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"standard_purchase_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"standard_selling_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"cost_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"batch_enabled" boolean DEFAULT false NOT NULL,
	"serial_enabled" boolean DEFAULT false NOT NULL,
	"expiry_enabled" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tax_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"rate_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"description" varchar(500),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "uoms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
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
CREATE TABLE "purchase_order_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"approval_level" integer NOT NULL,
	"approver_id" uuid NOT NULL,
	"decision" "approval_decision" NOT NULL,
	"comments" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"description" varchar(500),
	"quantity" numeric(14, 4) NOT NULL,
	"uom_id" uuid,
	"unit_rate" numeric(14, 2) NOT NULL,
	"discount_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tax_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"freight" numeric(14, 2) DEFAULT '0' NOT NULL,
	"line_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"received_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"po_number" varchar(30) NOT NULL,
	"po_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supplier_contact" varchar(150),
	"billing_address" text,
	"shipping_address" text,
	"branch_id" uuid,
	"warehouse_id" uuid NOT NULL,
	"buyer_id" uuid,
	"currency" varchar(3) DEFAULT 'INR' NOT NULL,
	"payment_terms" varchar(50),
	"delivery_terms" varchar(255),
	"expected_delivery_date" date,
	"gross_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"taxable_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"freight_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"other_charges" numeric(14, 2) DEFAULT '0' NOT NULL,
	"round_off" numeric(14, 2) DEFAULT '0' NOT NULL,
	"grand_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" "po_status" DEFAULT 'DRAFT' NOT NULL,
	"required_approval_levels" integer DEFAULT 1 NOT NULL,
	"current_approval_level" integer DEFAULT 0 NOT NULL,
	"approved_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(500),
	"remarks" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "goods_receipt_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"grn_number" varchar(30) NOT NULL,
	"grn_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"received_by_id" uuid,
	"vehicle_number" varchar(30),
	"delivery_note_number" varchar(50),
	"supplier_invoice_number" varchar(50),
	"remarks" text,
	"status" "grn_status" DEFAULT 'DRAFT' NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid,
	"total_received_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"total_accepted_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"total_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "grn_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"grn_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"purchase_order_item_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"received_quantity" numeric(14, 4) NOT NULL,
	"accepted_quantity" numeric(14, 4) NOT NULL,
	"rejected_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"damaged_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"unit_rate" numeric(14, 2) NOT NULL,
	"line_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"batch_number" varchar(50),
	"serial_numbers" jsonb,
	"manufacturing_date" date,
	"expiry_date" date,
	"remarks" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_balances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"reserved_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"in_transit_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"avg_unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"stock_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"last_movement_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"txn_type" "stock_txn_type" NOT NULL,
	"txn_date" date NOT NULL,
	"batch_number" varchar(50),
	"serial_number" varchar(100),
	"opening_quantity" numeric(14, 4) NOT NULL,
	"in_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"out_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"balance_quantity" numeric(14, 4) NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"balance_unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"stock_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"reference_type" varchar(40) NOT NULL,
	"reference_id" uuid,
	"reference_number" varchar(30),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "manager_id" uuid;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "address_line1" varchar(255);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "city" varchar(100);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "state" varchar(100);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "country" varchar(100);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "postal_code" varchar(20);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "contact_person" varchar(150);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "contact_number" varchar(20);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "capacity" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "updated_by" uuid;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "number_series" ADD CONSTRAINT "number_series_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_categories" ADD CONSTRAINT "supplier_categories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_types" ADD CONSTRAINT "supplier_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_supplier_type_id_supplier_types_id_fk" FOREIGN KEY ("supplier_type_id") REFERENCES "public"."supplier_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_supplier_category_id_supplier_categories_id_fk" FOREIGN KEY ("supplier_category_id") REFERENCES "public"."supplier_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_parent_id_product_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."product_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_product_category_id_product_categories_id_fk" FOREIGN KEY ("product_category_id") REFERENCES "public"."product_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_sub_category_id_product_categories_id_fk" FOREIGN KEY ("sub_category_id") REFERENCES "public"."product_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_purchase_uom_id_uoms_id_fk" FOREIGN KEY ("purchase_uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_sales_uom_id_uoms_id_fk" FOREIGN KEY ("sales_uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_tax_group_id_tax_groups_id_fk" FOREIGN KEY ("tax_group_id") REFERENCES "public"."tax_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_groups" ADD CONSTRAINT "tax_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uoms" ADD CONSTRAINT "uoms_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_approvals" ADD CONSTRAINT "purchase_order_approvals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_approvals" ADD CONSTRAINT "purchase_order_approvals_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_approvals" ADD CONSTRAINT "purchase_order_approvals_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_received_by_id_users_id_fk" FOREIGN KEY ("received_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_items" ADD CONSTRAINT "grn_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_items" ADD CONSTRAINT "grn_items_grn_id_goods_receipt_notes_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."goods_receipt_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_items" ADD CONSTRAINT "grn_items_purchase_order_item_id_purchase_order_items_id_fk" FOREIGN KEY ("purchase_order_item_id") REFERENCES "public"."purchase_order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_items" ADD CONSTRAINT "grn_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "number_series_tenant_doc_type_idx" ON "number_series" USING btree ("tenant_id","doc_type");--> statement-breakpoint
CREATE INDEX "supplier_categories_tenant_id_idx" ON "supplier_categories" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_categories_tenant_code_idx" ON "supplier_categories" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "supplier_types_tenant_id_idx" ON "supplier_types" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_types_tenant_code_idx" ON "supplier_types" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "suppliers_tenant_id_idx" ON "suppliers" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_tenant_supplier_code_idx" ON "suppliers" USING btree ("tenant_id","supplier_code");--> statement-breakpoint
CREATE INDEX "suppliers_tenant_status_idx" ON "suppliers" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "suppliers_tenant_name_idx" ON "suppliers" USING btree ("tenant_id","supplier_name");--> statement-breakpoint
CREATE INDEX "suppliers_tenant_gst_idx" ON "suppliers" USING btree ("tenant_id","gst_number");--> statement-breakpoint
CREATE INDEX "brands_tenant_id_idx" ON "brands" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "brands_tenant_code_idx" ON "brands" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "product_categories_tenant_id_idx" ON "product_categories" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_categories_tenant_code_idx" ON "product_categories" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "product_categories_parent_idx" ON "product_categories" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "products_tenant_id_idx" ON "products" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_tenant_product_code_idx" ON "products" USING btree ("tenant_id","product_code");--> statement-breakpoint
CREATE UNIQUE INDEX "products_tenant_sku_idx" ON "products" USING btree ("tenant_id","sku");--> statement-breakpoint
CREATE INDEX "products_tenant_barcode_idx" ON "products" USING btree ("tenant_id","barcode");--> statement-breakpoint
CREATE INDEX "products_tenant_category_idx" ON "products" USING btree ("tenant_id","product_category_id");--> statement-breakpoint
CREATE INDEX "products_tenant_name_idx" ON "products" USING btree ("tenant_id","product_name");--> statement-breakpoint
CREATE INDEX "tax_groups_tenant_id_idx" ON "tax_groups" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tax_groups_tenant_code_idx" ON "tax_groups" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "uoms_tenant_id_idx" ON "uoms" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uoms_tenant_code_idx" ON "uoms" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "purchase_order_approvals_tenant_id_idx" ON "purchase_order_approvals" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "purchase_order_approvals_po_idx" ON "purchase_order_approvals" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "purchase_order_items_tenant_id_idx" ON "purchase_order_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "purchase_order_items_po_idx" ON "purchase_order_items" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "purchase_order_items_product_idx" ON "purchase_order_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_tenant_id_idx" ON "purchase_orders" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_orders_tenant_po_number_idx" ON "purchase_orders" USING btree ("tenant_id","po_number");--> statement-breakpoint
CREATE INDEX "purchase_orders_tenant_status_idx" ON "purchase_orders" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "purchase_orders_tenant_supplier_idx" ON "purchase_orders" USING btree ("tenant_id","supplier_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_tenant_date_idx" ON "purchase_orders" USING btree ("tenant_id","po_date");--> statement-breakpoint
CREATE INDEX "goods_receipt_notes_tenant_id_idx" ON "goods_receipt_notes" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "goods_receipt_notes_tenant_grn_number_idx" ON "goods_receipt_notes" USING btree ("tenant_id","grn_number");--> statement-breakpoint
CREATE INDEX "goods_receipt_notes_tenant_po_idx" ON "goods_receipt_notes" USING btree ("tenant_id","purchase_order_id");--> statement-breakpoint
CREATE INDEX "goods_receipt_notes_tenant_status_idx" ON "goods_receipt_notes" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "goods_receipt_notes_tenant_date_idx" ON "goods_receipt_notes" USING btree ("tenant_id","grn_date");--> statement-breakpoint
CREATE INDEX "grn_items_tenant_id_idx" ON "grn_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "grn_items_grn_idx" ON "grn_items" USING btree ("grn_id");--> statement-breakpoint
CREATE INDEX "grn_items_po_item_idx" ON "grn_items" USING btree ("purchase_order_item_id");--> statement-breakpoint
CREATE INDEX "grn_items_product_idx" ON "grn_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_balances_tenant_product_warehouse_idx" ON "stock_balances" USING btree ("tenant_id","product_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_balances_tenant_id_idx" ON "stock_balances" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "stock_balances_tenant_warehouse_idx" ON "stock_balances" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_ledger_tenant_id_idx" ON "stock_ledger" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "stock_ledger_tenant_product_warehouse_idx" ON "stock_ledger" USING btree ("tenant_id","product_id","warehouse_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_ledger_tenant_date_idx" ON "stock_ledger" USING btree ("tenant_id","txn_date");--> statement-breakpoint
CREATE INDEX "stock_ledger_reference_idx" ON "stock_ledger" USING btree ("tenant_id","reference_type","reference_id");--> statement-breakpoint
CREATE UNIQUE INDEX "warehouses_tenant_code_idx" ON "warehouses" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "warehouses_tenant_branch_idx" ON "warehouses" USING btree ("tenant_id","branch_id");