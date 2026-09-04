CREATE TYPE "public"."audience_type" AS ENUM('LEADS', 'CUSTOMERS', 'PROSPECTS', 'NEW_CUSTOMERS', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."campaign_response" AS ENUM('PENDING', 'CONTACTED', 'INTERESTED', 'NOT_INTERESTED', 'CONVERTED', 'UNSUBSCRIBED', 'INVALID');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."campaign_expense_status" AS ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'POSTED');--> statement-breakpoint
CREATE TABLE "campaign_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"expense_number" varchar(30) NOT NULL,
	"expense_date" date NOT NULL,
	"category" varchar(60) NOT NULL,
	"description" text,
	"amount" numeric(14, 2) NOT NULL,
	"vendor" varchar(255),
	"reference_number" varchar(60),
	"status" "campaign_expense_status" DEFAULT 'DRAFT' NOT NULL,
	"approved_by_id" uuid,
	"approved_at" timestamp with time zone,
	"approval_comments" text,
	"posted_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "campaign_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"lead_id" uuid,
	"customer_id" uuid,
	"contact_id" uuid,
	"response" "campaign_response" DEFAULT 'PENDING' NOT NULL,
	"responded_at" timestamp with time zone,
	"remarks" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign_types" (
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
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campaign_number" varchar(30) NOT NULL,
	"campaign_name" varchar(255) NOT NULL,
	"campaign_type_id" uuid,
	"channel_id" uuid,
	"objective" text,
	"start_date" date,
	"end_date" date,
	"owner_id" uuid,
	"sales_team_id" uuid,
	"territory_id" uuid,
	"audience_type" "audience_type" DEFAULT 'LEADS' NOT NULL,
	"status" "campaign_status" DEFAULT 'DRAFT' NOT NULL,
	"planned_budget" numeric(14, 2) DEFAULT '0' NOT NULL,
	"expected_revenue" numeric(14, 2) DEFAULT '0' NOT NULL,
	"expected_leads" integer DEFAULT 0 NOT NULL,
	"lead_source_id" uuid,
	"description" text,
	"launched_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "marketing_channels" (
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
ALTER TABLE "leads" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "campaign_expenses" ADD CONSTRAINT "campaign_expenses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_expenses" ADD CONSTRAINT "campaign_expenses_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_expenses" ADD CONSTRAINT "campaign_expenses_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_types" ADD CONSTRAINT "campaign_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_campaign_type_id_campaign_types_id_fk" FOREIGN KEY ("campaign_type_id") REFERENCES "public"."campaign_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_channel_id_marketing_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."marketing_channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_sales_team_id_sales_teams_id_fk" FOREIGN KEY ("sales_team_id") REFERENCES "public"."sales_teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_lead_source_id_lead_sources_id_fk" FOREIGN KEY ("lead_source_id") REFERENCES "public"."lead_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_channels" ADD CONSTRAINT "marketing_channels_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_expenses_tenant_id_idx" ON "campaign_expenses" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_expenses_tenant_number_idx" ON "campaign_expenses" USING btree ("tenant_id","expense_number") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "campaign_expenses_campaign_idx" ON "campaign_expenses" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE INDEX "campaign_members_tenant_id_idx" ON "campaign_members" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "campaign_members_campaign_idx" ON "campaign_members" USING btree ("campaign_id","response");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_members_campaign_lead_idx" ON "campaign_members" USING btree ("campaign_id","lead_id") WHERE lead_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_members_campaign_contact_idx" ON "campaign_members" USING btree ("campaign_id","contact_id") WHERE contact_id is not null;--> statement-breakpoint
CREATE INDEX "campaign_types_tenant_id_idx" ON "campaign_types" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_types_tenant_code_idx" ON "campaign_types" USING btree ("tenant_id","code") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "campaigns_tenant_id_idx" ON "campaigns" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_tenant_number_idx" ON "campaigns" USING btree ("tenant_id","campaign_number") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "campaigns_tenant_status_idx" ON "campaigns" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "campaigns_tenant_dates_idx" ON "campaigns" USING btree ("tenant_id","start_date","end_date");--> statement-breakpoint
CREATE INDEX "marketing_channels_tenant_id_idx" ON "marketing_channels" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_channels_tenant_code_idx" ON "marketing_channels" USING btree ("tenant_id","code") WHERE deleted_at is null;