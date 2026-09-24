CREATE TYPE "public"."terms_set_kind" AS ENUM('STANDARD', 'SPECIAL');--> statement-breakpoint
CREATE TABLE "terms_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" "terms_set_kind" NOT NULL,
	"document_type" varchar(40) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"clauses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"terms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "pan_number" varchar(10);--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "hsn_code" varchar(20);--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "gem_seller_id" varchar(50);--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "landline" varchar(100);--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "tagline" varchar(255);--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "document_title" varchar(100);--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "enquiry_number" varchar(100);--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "customer_reference" varchar(100);--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "validity_days" integer;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "intro_note" text;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "footer_note" text;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "special_terms" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "standard_terms" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "query_contacts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "checked_by" uuid;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "bill_to_party" jsonb;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "ship_to_party" jsonb;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "customer_po_number" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "customer_po_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "enquiry_number" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "enquiry_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "amendment_reference" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "delivery_type_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "po_schedule_date" varchar(200);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "commitment_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "delivery_term" varchar(200);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "pbg_psd_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "ld_applicable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "rm_clearance_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "pdi_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "fai_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "warranty_terms" varchar(200);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "drawing_approval_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "swo_number" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "swo_schedule_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "pwo_number" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "pwo_schedule_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "dap_number" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "freight_percent" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "freight_tax_percent" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "freight_tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "proforma_invoice_number" varchar(100);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "proforma_invoice_date" date;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "checked_by" uuid;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "docket_number" varchar(50);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "eway_bill_number" varchar(30);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "qc_report_date" date;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "qc_verified_by" varchar(150);--> statement-breakpoint
ALTER TABLE "terms_sets" ADD CONSTRAINT "terms_sets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "terms_sets_tenant_idx" ON "terms_sets" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "terms_sets_tenant_doc_idx" ON "terms_sets" USING btree ("tenant_id","document_type","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_sets_tenant_name_idx" ON "terms_sets" USING btree ("tenant_id","kind","document_type","name") WHERE deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "terms_sets_default_idx" ON "terms_sets" USING btree ("tenant_id","kind","document_type") WHERE is_default = true and deleted_at is null;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD CONSTRAINT "sale_orders_delivery_type_id_delivery_types_id_fk" FOREIGN KEY ("delivery_type_id") REFERENCES "public"."delivery_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD CONSTRAINT "sale_orders_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;