ALTER TABLE "products" ADD COLUMN "is_crm_product" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_purchase_item" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_inventory_item" boolean DEFAULT true NOT NULL;