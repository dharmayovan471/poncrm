CREATE TABLE "customer_origins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" varchar(500),
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "customer_sectors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" varchar(500),
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "origin_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "sector_id" uuid;--> statement-breakpoint
ALTER TABLE "customer_origins" ADD CONSTRAINT "customer_origins_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sectors" ADD CONSTRAINT "customer_sectors_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_origins_tenant_id_idx" ON "customer_origins" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_origins_tenant_code_idx" ON "customer_origins" USING btree ("tenant_id","code") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "customer_sectors_tenant_id_idx" ON "customer_sectors" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_sectors_tenant_code_idx" ON "customer_sectors" USING btree ("tenant_id","code") WHERE deleted_at is null;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_origin_id_customer_origins_id_fk" FOREIGN KEY ("origin_id") REFERENCES "public"."customer_origins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_sector_id_customer_sectors_id_fk" FOREIGN KEY ("sector_id") REFERENCES "public"."customer_sectors"("id") ON DELETE no action ON UPDATE no action;