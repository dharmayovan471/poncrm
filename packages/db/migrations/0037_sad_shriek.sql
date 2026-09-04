CREATE TABLE "customer_divisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"division_code" varchar(20) NOT NULL,
	"division_name" varchar(150) NOT NULL,
	"division_type" varchar(50),
	"address_line1" varchar(255),
	"city" varchar(100),
	"district" varchar(100),
	"state" varchar(100),
	"country" varchar(100),
	"postal_code" varchar(20),
	"country_id" uuid,
	"state_id" uuid,
	"district_id" uuid,
	"latitude" numeric(10, 7),
	"longitude" numeric(10, 7),
	"formatted_address" text,
	"place_id" varchar(255),
	"contact_number" varchar(20),
	"email" varchar(255),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "division_id" uuid;--> statement-breakpoint
ALTER TABLE "document_number_configs" ADD COLUMN "include_division_code" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "division_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "division_id" uuid;--> statement-breakpoint
ALTER TABLE "customer_divisions" ADD CONSTRAINT "customer_divisions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_divisions" ADD CONSTRAINT "customer_divisions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_divisions" ADD CONSTRAINT "customer_divisions_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_divisions" ADD CONSTRAINT "customer_divisions_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_divisions" ADD CONSTRAINT "customer_divisions_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_divisions_tenant_customer_idx" ON "customer_divisions" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_divisions_customer_code_idx" ON "customer_divisions" USING btree ("customer_id","division_code") WHERE deleted_at is null;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_division_id_customer_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."customer_divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_division_id_customer_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."customer_divisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leads_tenant_customer_idx" ON "leads" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "leads_tenant_division_idx" ON "leads" USING btree ("tenant_id","division_id");--> statement-breakpoint
CREATE INDEX "contacts_division_idx" ON "contacts" USING btree ("tenant_id","division_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_division_primary_idx" ON "contacts" USING btree ("division_id") WHERE is_primary = true and deleted_at is null and division_id is not null;--> statement-breakpoint
CREATE INDEX "opportunities_tenant_division_idx" ON "opportunities" USING btree ("tenant_id","division_id");