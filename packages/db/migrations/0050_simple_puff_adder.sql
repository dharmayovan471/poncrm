CREATE TABLE "sale_order_opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sale_order_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "mpn_number" varchar(100);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "copied_from_opportunity_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_order_opportunities" ADD CONSTRAINT "sale_order_opportunities_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_order_opportunities" ADD CONSTRAINT "sale_order_opportunities_sale_order_id_sale_orders_id_fk" FOREIGN KEY ("sale_order_id") REFERENCES "public"."sale_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_order_opportunities_tenant_idx" ON "sale_order_opportunities" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "sale_order_opportunities_order_idx" ON "sale_order_opportunities" USING btree ("sale_order_id");--> statement-breakpoint
CREATE INDEX "sale_order_opportunities_opportunity_idx" ON "sale_order_opportunities" USING btree ("tenant_id","opportunity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_order_opportunities_pair_idx" ON "sale_order_opportunities" USING btree ("sale_order_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "products_tenant_mpn_idx" ON "products" USING btree ("tenant_id","mpn_number");