CREATE TYPE "public"."quotation_status" AS ENUM('RECEIVED', 'UNDER_REVIEW', 'SELECTED', 'REJECTED', 'CONVERTED_TO_PO', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."requisition_priority" AS ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."requisition_status" AS ENUM('DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONVERTED_TO_RFQ', 'CONVERTED_TO_PO', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."rfq_status" AS ENUM('DRAFT', 'SENT', 'PARTIALLY_RESPONDED', 'RESPONDED', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "purchase_requisition_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purchase_requisition_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"description" varchar(500),
	"requested_quantity" numeric(14, 4) NOT NULL,
	"uom_id" uuid,
	"required_date" date,
	"estimated_rate" numeric(14, 2) DEFAULT '0' NOT NULL,
	"estimated_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_requisitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"pr_number" varchar(30) NOT NULL,
	"pr_date" date NOT NULL,
	"requested_by_id" uuid,
	"department_id" uuid,
	"branch_id" uuid,
	"warehouse_id" uuid,
	"required_date" date,
	"priority" "requisition_priority" DEFAULT 'NORMAL' NOT NULL,
	"remarks" text,
	"status" "requisition_status" DEFAULT 'DRAFT' NOT NULL,
	"approved_by_id" uuid,
	"approved_at" timestamp with time zone,
	"approval_comments" text,
	"rejected_reason" varchar(500),
	"estimated_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rfq_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rfq_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"description" varchar(500),
	"requested_quantity" numeric(14, 4) NOT NULL,
	"uom_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rfq_suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rfq_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"sent_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rfqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rfq_number" varchar(30) NOT NULL,
	"rfq_date" date NOT NULL,
	"purchase_requisition_id" uuid,
	"required_date" date,
	"buyer_id" uuid,
	"currency" varchar(3) DEFAULT 'INR' NOT NULL,
	"terms" text,
	"remarks" text,
	"status" "rfq_status" DEFAULT 'DRAFT' NOT NULL,
	"sent_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "supplier_quotation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"supplier_quotation_id" uuid NOT NULL,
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
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_quotations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"quotation_number" varchar(30) NOT NULL,
	"quotation_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"rfq_id" uuid,
	"supplier_reference" varchar(50),
	"valid_until" date,
	"currency" varchar(3) DEFAULT 'INR' NOT NULL,
	"payment_terms" varchar(50),
	"delivery_terms" varchar(255),
	"delivery_days" integer,
	"remarks" text,
	"gross_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"taxable_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"freight_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"other_charges" numeric(14, 2) DEFAULT '0' NOT NULL,
	"round_off" numeric(14, 2) DEFAULT '0' NOT NULL,
	"grand_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" "quotation_status" DEFAULT 'RECEIVED' NOT NULL,
	"selected_at" timestamp with time zone,
	"selected_by_id" uuid,
	"converted_purchase_order_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "reference_requisition_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "reference_rfq_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "source_quotation_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_requisition_items" ADD CONSTRAINT "purchase_requisition_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_items" ADD CONSTRAINT "purchase_requisition_items_purchase_requisition_id_purchase_requisitions_id_fk" FOREIGN KEY ("purchase_requisition_id") REFERENCES "public"."purchase_requisitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_items" ADD CONSTRAINT "purchase_requisition_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_items" ADD CONSTRAINT "purchase_requisition_items_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_suppliers" ADD CONSTRAINT "rfq_suppliers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_suppliers" ADD CONSTRAINT "rfq_suppliers_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_suppliers" ADD CONSTRAINT "rfq_suppliers_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_purchase_requisition_id_purchase_requisitions_id_fk" FOREIGN KEY ("purchase_requisition_id") REFERENCES "public"."purchase_requisitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotation_items" ADD CONSTRAINT "supplier_quotation_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotation_items" ADD CONSTRAINT "supplier_quotation_items_supplier_quotation_id_supplier_quotations_id_fk" FOREIGN KEY ("supplier_quotation_id") REFERENCES "public"."supplier_quotations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotation_items" ADD CONSTRAINT "supplier_quotation_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotation_items" ADD CONSTRAINT "supplier_quotation_items_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_selected_by_id_users_id_fk" FOREIGN KEY ("selected_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_converted_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("converted_purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_requisition_items_tenant_id_idx" ON "purchase_requisition_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "purchase_requisition_items_pr_idx" ON "purchase_requisition_items" USING btree ("purchase_requisition_id");--> statement-breakpoint
CREATE INDEX "purchase_requisition_items_product_idx" ON "purchase_requisition_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "purchase_requisitions_tenant_id_idx" ON "purchase_requisitions" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_requisitions_tenant_pr_number_idx" ON "purchase_requisitions" USING btree ("tenant_id","pr_number");--> statement-breakpoint
CREATE INDEX "purchase_requisitions_tenant_status_idx" ON "purchase_requisitions" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "purchase_requisitions_tenant_date_idx" ON "purchase_requisitions" USING btree ("tenant_id","pr_date");--> statement-breakpoint
CREATE INDEX "rfq_items_tenant_id_idx" ON "rfq_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "rfq_items_rfq_idx" ON "rfq_items" USING btree ("rfq_id");--> statement-breakpoint
CREATE INDEX "rfq_items_product_idx" ON "rfq_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "rfq_suppliers_tenant_id_idx" ON "rfq_suppliers" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "rfq_suppliers_rfq_idx" ON "rfq_suppliers" USING btree ("rfq_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rfq_suppliers_rfq_supplier_idx" ON "rfq_suppliers" USING btree ("rfq_id","supplier_id");--> statement-breakpoint
CREATE INDEX "rfqs_tenant_id_idx" ON "rfqs" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rfqs_tenant_rfq_number_idx" ON "rfqs" USING btree ("tenant_id","rfq_number");--> statement-breakpoint
CREATE INDEX "rfqs_tenant_status_idx" ON "rfqs" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "rfqs_tenant_pr_idx" ON "rfqs" USING btree ("tenant_id","purchase_requisition_id");--> statement-breakpoint
CREATE INDEX "supplier_quotation_items_tenant_id_idx" ON "supplier_quotation_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "supplier_quotation_items_quotation_idx" ON "supplier_quotation_items" USING btree ("supplier_quotation_id");--> statement-breakpoint
CREATE INDEX "supplier_quotation_items_product_idx" ON "supplier_quotation_items" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "supplier_quotations_tenant_id_idx" ON "supplier_quotations" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_quotations_tenant_quotation_number_idx" ON "supplier_quotations" USING btree ("tenant_id","quotation_number");--> statement-breakpoint
CREATE INDEX "supplier_quotations_tenant_rfq_idx" ON "supplier_quotations" USING btree ("tenant_id","rfq_id");--> statement-breakpoint
CREATE INDEX "supplier_quotations_tenant_supplier_idx" ON "supplier_quotations" USING btree ("tenant_id","supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_quotations_tenant_status_idx" ON "supplier_quotations" USING btree ("tenant_id","status");