CREATE TYPE "public"."adjustment_reason" AS ENUM('PHYSICAL_COUNT', 'DAMAGE', 'EXPIRED', 'LOST', 'FOUND', 'CORRECTION', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."adjustment_status" AS ENUM('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."adjustment_type" AS ENUM('INCREASE', 'DECREASE');--> statement-breakpoint
CREATE TYPE "public"."transfer_status" AS ENUM('DRAFT', 'APPROVED', 'DISPATCHED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "opening_stock_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"opening_stock_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"unit_cost" numeric(14, 4) NOT NULL,
	"total_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"batch_number" varchar(50),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opening_stocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"opening_number" varchar(30) NOT NULL,
	"opening_date" date NOT NULL,
	"financial_year" varchar(20),
	"warehouse_id" uuid NOT NULL,
	"remarks" text,
	"status" "adjustment_status" DEFAULT 'DRAFT' NOT NULL,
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
CREATE TABLE "stock_adjustment_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"stock_adjustment_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"system_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"physical_quantity" numeric(14, 4),
	"adjustment_quantity" numeric(14, 4) NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"line_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"batch_number" varchar(50),
	"remarks" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"adjustment_number" varchar(30) NOT NULL,
	"adjustment_date" date NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"adjustment_type" "adjustment_type" NOT NULL,
	"reason" "adjustment_reason" NOT NULL,
	"remarks" text,
	"status" "adjustment_status" DEFAULT 'DRAFT' NOT NULL,
	"approved_by_id" uuid,
	"approved_at" timestamp with time zone,
	"approval_comments" text,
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
CREATE TABLE "stock_transfer_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"stock_transfer_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"dispatched_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"received_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"batch_number" varchar(50),
	"remarks" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"transfer_number" varchar(30) NOT NULL,
	"transfer_date" date NOT NULL,
	"source_warehouse_id" uuid NOT NULL,
	"destination_warehouse_id" uuid NOT NULL,
	"remarks" text,
	"status" "transfer_status" DEFAULT 'DRAFT' NOT NULL,
	"approved_by_id" uuid,
	"approved_at" timestamp with time zone,
	"dispatched_at" timestamp with time zone,
	"dispatched_by" uuid,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "opening_stock_items" ADD CONSTRAINT "opening_stock_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_stock_items" ADD CONSTRAINT "opening_stock_items_opening_stock_id_opening_stocks_id_fk" FOREIGN KEY ("opening_stock_id") REFERENCES "public"."opening_stocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_stock_items" ADD CONSTRAINT "opening_stock_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_stocks" ADD CONSTRAINT "opening_stocks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_stocks" ADD CONSTRAINT "opening_stocks_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_stocks" ADD CONSTRAINT "opening_stocks_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustment_items" ADD CONSTRAINT "stock_adjustment_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustment_items" ADD CONSTRAINT "stock_adjustment_items_stock_adjustment_id_stock_adjustments_id_fk" FOREIGN KEY ("stock_adjustment_id") REFERENCES "public"."stock_adjustments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustment_items" ADD CONSTRAINT "stock_adjustment_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_stock_transfer_id_stock_transfers_id_fk" FOREIGN KEY ("stock_transfer_id") REFERENCES "public"."stock_transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_source_warehouse_id_warehouses_id_fk" FOREIGN KEY ("source_warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_destination_warehouse_id_warehouses_id_fk" FOREIGN KEY ("destination_warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_dispatched_by_users_id_fk" FOREIGN KEY ("dispatched_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "opening_stock_items_tenant_id_idx" ON "opening_stock_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "opening_stock_items_opening_idx" ON "opening_stock_items" USING btree ("opening_stock_id");--> statement-breakpoint
CREATE INDEX "opening_stock_items_product_idx" ON "opening_stock_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "opening_stocks_tenant_id_idx" ON "opening_stocks" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opening_stocks_tenant_number_idx" ON "opening_stocks" USING btree ("tenant_id","opening_number");--> statement-breakpoint
CREATE INDEX "opening_stocks_tenant_warehouse_idx" ON "opening_stocks" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_adjustment_items_tenant_id_idx" ON "stock_adjustment_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "stock_adjustment_items_adjustment_idx" ON "stock_adjustment_items" USING btree ("stock_adjustment_id");--> statement-breakpoint
CREATE INDEX "stock_adjustment_items_product_idx" ON "stock_adjustment_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_adjustments_tenant_id_idx" ON "stock_adjustments" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_adjustments_tenant_number_idx" ON "stock_adjustments" USING btree ("tenant_id","adjustment_number");--> statement-breakpoint
CREATE INDEX "stock_adjustments_tenant_status_idx" ON "stock_adjustments" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "stock_adjustments_tenant_date_idx" ON "stock_adjustments" USING btree ("tenant_id","adjustment_date");--> statement-breakpoint
CREATE INDEX "stock_adjustments_tenant_warehouse_idx" ON "stock_adjustments" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_transfer_items_tenant_id_idx" ON "stock_transfer_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "stock_transfer_items_transfer_idx" ON "stock_transfer_items" USING btree ("stock_transfer_id");--> statement-breakpoint
CREATE INDEX "stock_transfer_items_product_idx" ON "stock_transfer_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_transfers_tenant_id_idx" ON "stock_transfers" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_transfers_tenant_number_idx" ON "stock_transfers" USING btree ("tenant_id","transfer_number");--> statement-breakpoint
CREATE INDEX "stock_transfers_tenant_status_idx" ON "stock_transfers" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "stock_transfers_tenant_source_idx" ON "stock_transfers" USING btree ("tenant_id","source_warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_transfers_tenant_destination_idx" ON "stock_transfers" USING btree ("tenant_id","destination_warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_transfers_tenant_date_idx" ON "stock_transfers" USING btree ("tenant_id","transfer_date");