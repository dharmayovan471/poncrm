CREATE TYPE "public"."count_status" AS ENUM('DRAFT', 'IN_PROGRESS', 'PENDING_APPROVAL', 'APPROVED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "stock_count_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"stock_count_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"system_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"counted_quantity" numeric(14, 4),
	"variance_quantity" numeric(14, 4) DEFAULT '0' NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"variance_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"batch_number" varchar(50),
	"remarks" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_counts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"count_number" varchar(30) NOT NULL,
	"count_date" date NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"counted_by_id" uuid,
	"remarks" text,
	"status" "count_status" DEFAULT 'DRAFT' NOT NULL,
	"frozen_at" timestamp with time zone,
	"approved_by_id" uuid,
	"approved_at" timestamp with time zone,
	"approval_comments" text,
	"completed_at" timestamp with time zone,
	"adjustment_id" uuid,
	"total_lines" integer DEFAULT 0 NOT NULL,
	"counted_lines" integer DEFAULT 0 NOT NULL,
	"variance_lines" integer DEFAULT 0 NOT NULL,
	"variance_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_stock_count_id_stock_counts_id_fk" FOREIGN KEY ("stock_count_id") REFERENCES "public"."stock_counts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_counted_by_id_users_id_fk" FOREIGN KEY ("counted_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_adjustment_id_stock_adjustments_id_fk" FOREIGN KEY ("adjustment_id") REFERENCES "public"."stock_adjustments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_count_items_tenant_id_idx" ON "stock_count_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "stock_count_items_count_idx" ON "stock_count_items" USING btree ("stock_count_id");--> statement-breakpoint
CREATE INDEX "stock_count_items_product_idx" ON "stock_count_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_counts_tenant_id_idx" ON "stock_counts" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_counts_tenant_number_idx" ON "stock_counts" USING btree ("tenant_id","count_number");--> statement-breakpoint
CREATE INDEX "stock_counts_tenant_status_idx" ON "stock_counts" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "stock_counts_tenant_warehouse_idx" ON "stock_counts" USING btree ("tenant_id","warehouse_id");--> statement-breakpoint
CREATE INDEX "stock_counts_tenant_date_idx" ON "stock_counts" USING btree ("tenant_id","count_date");