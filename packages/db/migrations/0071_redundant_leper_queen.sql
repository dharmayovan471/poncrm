CREATE TABLE "saved_dashboard_filters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"dashboard_key" varchar(50) NOT NULL,
	"name" varchar(150) NOT NULL,
	"filters" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "saved_dashboard_filters" ADD CONSTRAINT "saved_dashboard_filters_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_dashboard_filters" ADD CONSTRAINT "saved_dashboard_filters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_dashboard_filters_user_idx" ON "saved_dashboard_filters" USING btree ("tenant_id","user_id","dashboard_key");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_dashboard_filters_name_idx" ON "saved_dashboard_filters" USING btree ("tenant_id","user_id","dashboard_key","name") WHERE deleted_at is null;