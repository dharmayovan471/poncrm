CREATE TYPE "public"."sales_invoice_status" AS ENUM('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "sales_invoice_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sales_invoice_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"description" varchar(500),
	"quantity" numeric(14, 4) NOT NULL,
	"uom_id" uuid,
	"unit_rate" numeric(14, 2) NOT NULL,
	"discount_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tax_group_id" uuid,
	"tax_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"line_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_invoice_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sales_invoice_id" uuid NOT NULL,
	"payment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" "payment_method" DEFAULT 'BANK_TRANSFER' NOT NULL,
	"reference_number" varchar(60),
	"remarks" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"invoice_number" varchar(30) NOT NULL,
	"invoice_date" date NOT NULL,
	"due_date" date,
	"customer_id" uuid NOT NULL,
	"division_id" uuid,
	"sale_order_id" uuid NOT NULL,
	"delivery_id" uuid,
	"subtotal" numeric(14, 2) DEFAULT '0' NOT NULL,
	"order_discount_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"order_discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"shipping_charge" numeric(14, 2) DEFAULT '0' NOT NULL,
	"other_charges" numeric(14, 2) DEFAULT '0' NOT NULL,
	"round_off" numeric(14, 2) DEFAULT '0' NOT NULL,
	"invoice_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" "sales_invoice_status" DEFAULT 'DRAFT' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(500),
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sales_invoice_items" ADD CONSTRAINT "sales_invoice_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_items" ADD CONSTRAINT "sales_invoice_items_sales_invoice_id_sales_invoices_id_fk" FOREIGN KEY ("sales_invoice_id") REFERENCES "public"."sales_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_items" ADD CONSTRAINT "sales_invoice_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_items" ADD CONSTRAINT "sales_invoice_items_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_items" ADD CONSTRAINT "sales_invoice_items_tax_group_id_tax_groups_id_fk" FOREIGN KEY ("tax_group_id") REFERENCES "public"."tax_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_payments" ADD CONSTRAINT "sales_invoice_payments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_payments" ADD CONSTRAINT "sales_invoice_payments_sales_invoice_id_sales_invoices_id_fk" FOREIGN KEY ("sales_invoice_id") REFERENCES "public"."sales_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_division_id_customer_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."customer_divisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_sale_order_id_sale_orders_id_fk" FOREIGN KEY ("sale_order_id") REFERENCES "public"."sale_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_invoice_items_tenant_id_idx" ON "sales_invoice_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_items_invoice_idx" ON "sales_invoice_items" USING btree ("sales_invoice_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_items_product_idx" ON "sales_invoice_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_payments_tenant_id_idx" ON "sales_invoice_payments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_payments_invoice_idx" ON "sales_invoice_payments" USING btree ("sales_invoice_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_payments_tenant_date_idx" ON "sales_invoice_payments" USING btree ("tenant_id","payment_date");--> statement-breakpoint
CREATE INDEX "sales_invoices_tenant_id_idx" ON "sales_invoices" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_invoices_tenant_number_idx" ON "sales_invoices" USING btree ("tenant_id","invoice_number");--> statement-breakpoint
CREATE INDEX "sales_invoices_tenant_customer_idx" ON "sales_invoices" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "sales_invoices_tenant_status_idx" ON "sales_invoices" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "sales_invoices_tenant_date_idx" ON "sales_invoices" USING btree ("tenant_id","invoice_date");--> statement-breakpoint
CREATE INDEX "sales_invoices_tenant_delivery_idx" ON "sales_invoices" USING btree ("tenant_id","delivery_id");--> statement-breakpoint
CREATE INDEX "sales_invoices_outstanding_idx" ON "sales_invoices" USING btree ("tenant_id","customer_id","status");