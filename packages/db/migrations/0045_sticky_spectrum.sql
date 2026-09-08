CREATE TYPE "public"."ai_entity_type" AS ENUM('LEAD', 'OPPORTUNITY');--> statement-breakpoint
CREATE TYPE "public"."ai_factor_direction" AS ENUM('POSITIVE', 'NEGATIVE');--> statement-breakpoint
CREATE TYPE "public"."ai_feedback_verdict" AS ENUM('CORRECT', 'INCORRECT', 'NOT_USEFUL');--> statement-breakpoint
CREATE TYPE "public"."ai_model_status" AS ENUM('TRAINING', 'ACTIVE', 'SUPERSEDED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."ai_model_type" AS ENUM('LEAD_CONVERSION', 'OPPORTUNITY_WIN');--> statement-breakpoint
CREATE TYPE "public"."ai_prediction_source" AS ENUM('RULES', 'MODEL');--> statement-breakpoint
CREATE TYPE "public"."ai_risk_level" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');--> statement-breakpoint
CREATE TYPE "public"."ai_training_gate" AS ENUM('PASSED', 'INSUFFICIENT_DATA');--> statement-breakpoint
CREATE TABLE "ai_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"prediction_id" uuid,
	"entity_type" "ai_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"user_id" uuid,
	"verdict" "ai_feedback_verdict" NOT NULL,
	"comment" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_model_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"model_type" "ai_model_type" NOT NULL,
	"version" integer NOT NULL,
	"status" "ai_model_status" DEFAULT 'TRAINING' NOT NULL,
	"trained_at" timestamp with time zone,
	"training_rows" integer DEFAULT 0 NOT NULL,
	"validation_rows" integer DEFAULT 0 NOT NULL,
	"accuracy" numeric(5, 4),
	"precision" numeric(5, 4),
	"recall" numeric(5, 4),
	"f1" numeric(5, 4),
	"auc" numeric(5, 4),
	"feature_schema" jsonb,
	"weights" jsonb,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_prediction_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"prediction_id" uuid NOT NULL,
	"direction" "ai_factor_direction" NOT NULL,
	"label" varchar(150) NOT NULL,
	"weight" numeric(6, 2),
	"detail" varchar(300),
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_predictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" "ai_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"prediction_type" "ai_model_type" NOT NULL,
	"score" integer,
	"probability" numeric(5, 2),
	"confidence" numeric(5, 2),
	"risk_level" "ai_risk_level",
	"recommended_action" varchar(255),
	"recommended_reason" varchar(500),
	"source" "ai_prediction_source" NOT NULL,
	"model_version_id" uuid,
	"input_hash" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ai_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"ai_enabled" boolean DEFAULT true NOT NULL,
	"predictive_enabled" boolean DEFAULT true NOT NULL,
	"chatbot_enabled" boolean DEFAULT false NOT NULL,
	"provider" varchar(30) DEFAULT 'SELF_HOSTED' NOT NULL,
	"confidence_threshold" numeric(5, 2) DEFAULT '60' NOT NULL,
	"refresh_frequency_hours" integer DEFAULT 24 NOT NULL,
	"score_bands" jsonb,
	"feature_weights" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_training_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"model_type" "ai_model_type" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"gate_result" "ai_training_gate" NOT NULL,
	"rows_considered" integer DEFAULT 0 NOT NULL,
	"rows_labelled" integer DEFAULT 0 NOT NULL,
	"message" text,
	"model_version_id" uuid,
	"triggered_by" uuid
);
--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_prediction_id_ai_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."ai_predictions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_model_versions" ADD CONSTRAINT "ai_model_versions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_prediction_factors" ADD CONSTRAINT "ai_prediction_factors_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_prediction_factors" ADD CONSTRAINT "ai_prediction_factors_prediction_id_ai_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."ai_predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_predictions" ADD CONSTRAINT "ai_predictions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_predictions" ADD CONSTRAINT "ai_predictions_model_version_id_ai_model_versions_id_fk" FOREIGN KEY ("model_version_id") REFERENCES "public"."ai_model_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_training_runs" ADD CONSTRAINT "ai_training_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_training_runs" ADD CONSTRAINT "ai_training_runs_model_version_id_ai_model_versions_id_fk" FOREIGN KEY ("model_version_id") REFERENCES "public"."ai_model_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_feedback_tenant_idx" ON "ai_feedback" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ai_feedback_entity_idx" ON "ai_feedback" USING btree ("tenant_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "ai_model_versions_tenant_idx" ON "ai_model_versions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ai_model_versions_tenant_type_status_idx" ON "ai_model_versions" USING btree ("tenant_id","model_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_model_versions_active_idx" ON "ai_model_versions" USING btree ("tenant_id","model_type") WHERE status = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "ai_prediction_factors_tenant_idx" ON "ai_prediction_factors" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ai_prediction_factors_prediction_idx" ON "ai_prediction_factors" USING btree ("prediction_id");--> statement-breakpoint
CREATE INDEX "ai_predictions_tenant_idx" ON "ai_predictions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ai_predictions_entity_idx" ON "ai_predictions" USING btree ("tenant_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "ai_predictions_expiry_idx" ON "ai_predictions" USING btree ("tenant_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_predictions_live_idx" ON "ai_predictions" USING btree ("tenant_id","entity_type","entity_id","prediction_type") WHERE expires_at is null;--> statement-breakpoint
CREATE INDEX "ai_training_runs_tenant_idx" ON "ai_training_runs" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ai_training_runs_tenant_type_idx" ON "ai_training_runs" USING btree ("tenant_id","model_type","started_at");