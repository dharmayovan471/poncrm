CREATE TYPE "public"."amendment_change_type" AS ENUM('ADDED', 'REMOVED', 'MODIFIED');--> statement-breakpoint
CREATE TYPE "public"."amendment_scope" AS ENUM('HEADER', 'ITEM');--> statement-breakpoint
CREATE TYPE "public"."po_amendment_status" AS ENUM('PENDING_APPROVAL', 'ACCEPTED', 'REVERTED');--> statement-breakpoint
CREATE TABLE "purchase_order_amendment_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"amendment_id" uuid NOT NULL,
	"scope" "amendment_scope" NOT NULL,
	"change_type" "amendment_change_type" NOT NULL,
	"line_number" integer,
	"product_name" varchar(255),
	"field_name" varchar(60) NOT NULL,
	"field_label" varchar(80) NOT NULL,
	"old_value" text,
	"new_value" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order_amendments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"amendment_number" integer NOT NULL,
	"reason" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"grand_total_before" numeric(14, 2) NOT NULL,
	"grand_total_after" numeric(14, 2) NOT NULL,
	"status_before" varchar(30) NOT NULL,
	"status" "po_amendment_status" DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"reverted_at" timestamp with time zone,
	"amended_by" uuid NOT NULL,
	"amended_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "amendment_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "last_amended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "purchase_order_amendment_changes" ADD CONSTRAINT "purchase_order_amendment_changes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_amendment_changes" ADD CONSTRAINT "purchase_order_amendment_changes_amendment_id_purchase_order_amendments_id_fk" FOREIGN KEY ("amendment_id") REFERENCES "public"."purchase_order_amendments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_amendments" ADD CONSTRAINT "purchase_order_amendments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_amendments" ADD CONSTRAINT "purchase_order_amendments_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_amendments" ADD CONSTRAINT "purchase_order_amendments_amended_by_users_id_fk" FOREIGN KEY ("amended_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "po_amendment_changes_tenant_id_idx" ON "purchase_order_amendment_changes" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "po_amendment_changes_amendment_idx" ON "purchase_order_amendment_changes" USING btree ("amendment_id");--> statement-breakpoint
CREATE INDEX "po_amendments_tenant_id_idx" ON "purchase_order_amendments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "po_amendments_po_idx" ON "purchase_order_amendments" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_amendments_po_number_idx" ON "purchase_order_amendments" USING btree ("purchase_order_id","amendment_number");