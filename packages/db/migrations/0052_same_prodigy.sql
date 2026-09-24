ALTER TABLE "lead_activities" ALTER COLUMN "lead_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_notes" ALTER COLUMN "lead_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_documents" ALTER COLUMN "lead_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_activities" ADD COLUMN "opportunity_id" uuid;--> statement-breakpoint
ALTER TABLE "lead_notes" ADD COLUMN "opportunity_id" uuid;--> statement-breakpoint
ALTER TABLE "lead_documents" ADD COLUMN "opportunity_id" uuid;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "opportunity_id" uuid;--> statement-breakpoint
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_documents" ADD CONSTRAINT "lead_documents_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_activities_tenant_opportunity_idx" ON "lead_activities" USING btree ("tenant_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "lead_notes_tenant_opportunity_idx" ON "lead_notes" USING btree ("tenant_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "lead_documents_tenant_opportunity_idx" ON "lead_documents" USING btree ("tenant_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "contacts_opportunity_idx" ON "contacts" USING btree ("tenant_id","opportunity_id");