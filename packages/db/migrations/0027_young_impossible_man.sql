ALTER TYPE "public"."follow_up_type" ADD VALUE 'MEETING';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'WHATSAPP';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'DEMO';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'SITE_VISIT';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'TECHNICAL_DISCUSSION';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'COMMERCIAL_DISCUSSION';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'PROPOSAL';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'FOLLOW_UP';--> statement-breakpoint
ALTER TYPE "public"."follow_up_type" ADD VALUE 'OTHER';--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ALTER COLUMN "lead_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ADD COLUMN "opportunity_id" uuid;--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ADD COLUMN "next_action" text;--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ADD CONSTRAINT "lead_follow_ups_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ADD CONSTRAINT "lead_follow_ups_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_follow_ups_tenant_opportunity_idx" ON "lead_follow_ups" USING btree ("tenant_id","opportunity_id");