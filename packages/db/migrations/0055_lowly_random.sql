CREATE TYPE "public"."negotiation_event_type" AS ENUM('CREATED', 'CUSTOMER_REQUEST', 'COUNTER_OFFER', 'CUSTOMER_COUNTER', 'APPROVAL_REQUESTED', 'APPROVAL_DECISION', 'ACCEPTED', 'REJECTED', 'CLOSED', 'NOTE');--> statement-breakpoint
CREATE TYPE "public"."negotiation_status" AS ENUM('OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER', 'INTERNAL_REVIEW', 'APPROVED', 'ACCEPTED', 'REJECTED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('DRAFT', 'PREPARED', 'INTERNAL_REVIEW', 'SUBMITTED', 'CUSTOMER_REVIEW', 'NEGOTIATION', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED');--> statement-breakpoint
CREATE TYPE "public"."proposal_version_status" AS ENUM('ACTIVE', 'SUPERSEDED');--> statement-breakpoint
CREATE TYPE "public"."quotation_revision_status" AS ENUM('ACTIVE', 'SUPERSEDED');--> statement-breakpoint
CREATE TABLE "proposal_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"proposal_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"reason" varchar(255),
	"snapshot" jsonb NOT NULL,
	"status" "proposal_version_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"proposal_number" varchar(30) NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"division_id" uuid,
	"contact_id" uuid,
	"proposal_date" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_until" timestamp with time zone,
	"prepared_by" uuid NOT NULL,
	"executive_summary" text,
	"customer_requirement" text,
	"solution_description" text,
	"scope_of_work" text,
	"deliverables" text,
	"implementation_plan" text,
	"commercial_summary" text,
	"terms_conditions" text,
	"status" "proposal_status" DEFAULT 'DRAFT' NOT NULL,
	"current_version" integer DEFAULT 1 NOT NULL,
	"converted_to_quotation_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "quotation_negotiation_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"negotiation_id" uuid NOT NULL,
	"approval_level" integer NOT NULL,
	"approver_id" uuid NOT NULL,
	"decision" "approval_decision" NOT NULL,
	"comments" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotation_negotiation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"negotiation_id" uuid NOT NULL,
	"event_type" "negotiation_event_type" NOT NULL,
	"amount" numeric(14, 2),
	"notes" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotation_negotiations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"negotiation_number" varchar(30) NOT NULL,
	"quotation_id" uuid NOT NULL,
	"quotation_revision_id" uuid,
	"negotiation_date" timestamp with time zone DEFAULT now() NOT NULL,
	"negotiated_by" uuid NOT NULL,
	"customer_contact_id" uuid,
	"negotiation_type" varchar(100),
	"customer_request" text,
	"current_offer" numeric(14, 2) NOT NULL,
	"customer_expected_price" numeric(14, 2),
	"proposed_price" numeric(14, 2),
	"discount_percent" numeric(5, 2),
	"commercial_terms" text,
	"payment_terms" text,
	"delivery_terms" text,
	"valid_until" timestamp with time zone,
	"remarks" text,
	"status" "negotiation_status" DEFAULT 'OPEN' NOT NULL,
	"next_follow_up_at" timestamp with time zone,
	"required_approval_levels" integer DEFAULT 0 NOT NULL,
	"current_approval_level" integer DEFAULT 0 NOT NULL,
	"resulting_revision_id" uuid,
	"closed_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotation_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"reason" varchar(255) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"grand_total" numeric(14, 2) NOT NULL,
	"status" "quotation_revision_status" DEFAULT 'ACTIVE' NOT NULL,
	"negotiation_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "source_quotation_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "source_negotiation_id" uuid;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_division_id_customer_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."customer_divisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_prepared_by_users_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiation_approvals" ADD CONSTRAINT "quotation_negotiation_approvals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiation_approvals" ADD CONSTRAINT "quotation_negotiation_approvals_negotiation_id_quotation_negotiations_id_fk" FOREIGN KEY ("negotiation_id") REFERENCES "public"."quotation_negotiations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiation_approvals" ADD CONSTRAINT "quotation_negotiation_approvals_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiation_events" ADD CONSTRAINT "quotation_negotiation_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiation_events" ADD CONSTRAINT "quotation_negotiation_events_negotiation_id_quotation_negotiations_id_fk" FOREIGN KEY ("negotiation_id") REFERENCES "public"."quotation_negotiations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiation_events" ADD CONSTRAINT "quotation_negotiation_events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_quotation_id_quotations_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_quotation_revision_id_quotation_revisions_id_fk" FOREIGN KEY ("quotation_revision_id") REFERENCES "public"."quotation_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_negotiated_by_users_id_fk" FOREIGN KEY ("negotiated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_customer_contact_id_contacts_id_fk" FOREIGN KEY ("customer_contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_revisions" ADD CONSTRAINT "quotation_revisions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_revisions" ADD CONSTRAINT "quotation_revisions_quotation_id_quotations_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_revisions" ADD CONSTRAINT "quotation_revisions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "proposal_versions_tenant_id_idx" ON "proposal_versions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "proposal_versions_proposal_idx" ON "proposal_versions" USING btree ("proposal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "proposal_versions_proposal_number_idx" ON "proposal_versions" USING btree ("proposal_id","version_number");--> statement-breakpoint
CREATE INDEX "proposals_tenant_id_idx" ON "proposals" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "proposals_opportunity_idx" ON "proposals" USING btree ("opportunity_id");--> statement-breakpoint
CREATE INDEX "proposals_tenant_status_idx" ON "proposals" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_tenant_number_idx" ON "proposals" USING btree ("tenant_id","proposal_number");--> statement-breakpoint
CREATE INDEX "quotation_negotiation_approvals_tenant_id_idx" ON "quotation_negotiation_approvals" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "quotation_negotiation_approvals_negotiation_idx" ON "quotation_negotiation_approvals" USING btree ("negotiation_id");--> statement-breakpoint
CREATE INDEX "quotation_negotiation_events_tenant_id_idx" ON "quotation_negotiation_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "quotation_negotiation_events_negotiation_idx" ON "quotation_negotiation_events" USING btree ("negotiation_id");--> statement-breakpoint
CREATE INDEX "quotation_negotiations_tenant_id_idx" ON "quotation_negotiations" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "quotation_negotiations_quotation_idx" ON "quotation_negotiations" USING btree ("quotation_id");--> statement-breakpoint
CREATE INDEX "quotation_negotiations_tenant_status_idx" ON "quotation_negotiations" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_negotiations_tenant_number_idx" ON "quotation_negotiations" USING btree ("tenant_id","negotiation_number");--> statement-breakpoint
CREATE INDEX "quotation_revisions_tenant_id_idx" ON "quotation_revisions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "quotation_revisions_quotation_idx" ON "quotation_revisions" USING btree ("quotation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_revisions_quotation_number_idx" ON "quotation_revisions" USING btree ("quotation_id","revision_number");