ALTER TABLE "quotations" ADD COLUMN "template_version_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "template_version_id" uuid;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD COLUMN "template_version_id" uuid;