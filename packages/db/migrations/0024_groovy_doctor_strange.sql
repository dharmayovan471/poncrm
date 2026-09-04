CREATE TYPE "public"."attachment_scope" AS ENUM('COMMON', 'PRODUCT', 'QUESTION_ANSWER');--> statement-breakpoint
CREATE TYPE "public"."feasibility_status" AS ENUM('NOT_STARTED', 'IN_REVIEW', 'INFO_REQUIRED', 'FEASIBLE', 'PARTIALLY_FEASIBLE', 'NOT_FEASIBLE', 'APPROVED');--> statement-breakpoint
CREATE TYPE "public"."question_type" AS ENUM('TEXT', 'TEXTAREA', 'NUMBER', 'DECIMAL', 'YES_NO', 'DROPDOWN', 'MULTISELECT', 'DATE', 'FILE_UPLOAD');--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"scope" "attachment_scope" NOT NULL,
	"lead_id" uuid,
	"opportunity_id" uuid,
	"product_requirement_id" uuid,
	"answer_id" uuid,
	"file_name" varchar(255) NOT NULL,
	"mime_type" varchar(150),
	"file_size_bytes" bigint,
	"drive_file_id" varchar(255),
	"drive_folder_id" varchar(255),
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "product_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"question_code" varchar(30) NOT NULL,
	"question" text NOT NULL,
	"question_type" "question_type" NOT NULL,
	"options" jsonb,
	"file_config" jsonb,
	"is_required" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "product_requirement_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_requirement_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"value_text" text,
	"value_number" numeric(18, 4),
	"value_date" date,
	"value_json" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"lead_id" uuid,
	"opportunity_id" uuid,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 2) NOT NULL,
	"uom_id" uuid,
	"description" text,
	"requirement_date" date,
	"remarks" text,
	"feasibility_status" "feasibility_status" DEFAULT 'NOT_STARTED' NOT NULL,
	"feasibility_notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_product_requirement_id_product_requirements_id_fk" FOREIGN KEY ("product_requirement_id") REFERENCES "public"."product_requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_answer_id_product_requirement_answers_id_fk" FOREIGN KEY ("answer_id") REFERENCES "public"."product_requirement_answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirement_answers" ADD CONSTRAINT "product_requirement_answers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirement_answers" ADD CONSTRAINT "product_requirement_answers_product_requirement_id_product_requirements_id_fk" FOREIGN KEY ("product_requirement_id") REFERENCES "public"."product_requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirement_answers" ADD CONSTRAINT "product_requirement_answers_question_id_product_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."product_questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD CONSTRAINT "product_requirements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD CONSTRAINT "product_requirements_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD CONSTRAINT "product_requirements_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD CONSTRAINT "product_requirements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD CONSTRAINT "product_requirements_uom_id_uoms_id_fk" FOREIGN KEY ("uom_id") REFERENCES "public"."uoms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_tenant_lead_idx" ON "attachments" USING btree ("tenant_id","lead_id");--> statement-breakpoint
CREATE INDEX "attachments_tenant_opportunity_idx" ON "attachments" USING btree ("tenant_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "attachments_tenant_requirement_idx" ON "attachments" USING btree ("tenant_id","product_requirement_id");--> statement-breakpoint
CREATE INDEX "attachments_tenant_answer_idx" ON "attachments" USING btree ("tenant_id","answer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_questions_tenant_product_code_idx" ON "product_questions" USING btree ("tenant_id","product_id","question_code") WHERE "product_questions"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "product_questions_tenant_product_order_idx" ON "product_questions" USING btree ("tenant_id","product_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "product_requirement_answers_line_question_idx" ON "product_requirement_answers" USING btree ("tenant_id","product_requirement_id","question_id");--> statement-breakpoint
CREATE INDEX "product_requirements_tenant_lead_idx" ON "product_requirements" USING btree ("tenant_id","lead_id");--> statement-breakpoint
CREATE INDEX "product_requirements_tenant_opportunity_idx" ON "product_requirements" USING btree ("tenant_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "product_requirements_tenant_product_idx" ON "product_requirements" USING btree ("tenant_id","product_id");