CREATE TABLE "sale_order_delivery_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sale_order_id" uuid NOT NULL,
	"sale_order_item_id" uuid NOT NULL,
	"line_number" integer DEFAULT 0 NOT NULL,
	"schedule_date" date NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"delivery_address" text,
	"remarks" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_order_delivery_schedules" ADD CONSTRAINT "sale_order_delivery_schedules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_order_delivery_schedules" ADD CONSTRAINT "sale_order_delivery_schedules_sale_order_id_sale_orders_id_fk" FOREIGN KEY ("sale_order_id") REFERENCES "public"."sale_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_order_delivery_schedules" ADD CONSTRAINT "sale_order_delivery_schedules_sale_order_item_id_sale_order_items_id_fk" FOREIGN KEY ("sale_order_item_id") REFERENCES "public"."sale_order_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "so_delivery_schedules_order_idx" ON "sale_order_delivery_schedules" USING btree ("sale_order_id");--> statement-breakpoint
CREATE INDEX "so_delivery_schedules_tenant_date_idx" ON "sale_order_delivery_schedules" USING btree ("tenant_id","schedule_date");--> statement-breakpoint
CREATE INDEX "so_delivery_schedules_item_idx" ON "sale_order_delivery_schedules" USING btree ("sale_order_item_id");