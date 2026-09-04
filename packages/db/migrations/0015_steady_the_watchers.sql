ALTER TABLE "leads" ADD COLUMN "lead_source_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "lead_status_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "lead_stage_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "lead_temperature_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "industry_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "territory_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "sales_team_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "lost_reason_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_lead_source_id_lead_sources_id_fk" FOREIGN KEY ("lead_source_id") REFERENCES "public"."lead_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_lead_status_id_lead_statuses_id_fk" FOREIGN KEY ("lead_status_id") REFERENCES "public"."lead_statuses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_lead_stage_id_lead_stages_id_fk" FOREIGN KEY ("lead_stage_id") REFERENCES "public"."lead_stages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_lead_temperature_id_lead_temperatures_id_fk" FOREIGN KEY ("lead_temperature_id") REFERENCES "public"."lead_temperatures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_industry_id_industries_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."industries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_sales_team_id_sales_teams_id_fk" FOREIGN KEY ("sales_team_id") REFERENCES "public"."sales_teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_lost_reason_id_lost_reasons_id_fk" FOREIGN KEY ("lost_reason_id") REFERENCES "public"."lost_reasons"("id") ON DELETE no action ON UPDATE no action;