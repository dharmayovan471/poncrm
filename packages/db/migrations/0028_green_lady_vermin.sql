ALTER TYPE "public"."question_type" ADD VALUE 'RADIO';--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'DATETIME';--> statement-breakpoint
CREATE TABLE "product_types" (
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
CREATE TABLE "product_question_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_type_id" uuid,
	"product_id" uuid,
	"template_name" varchar(150) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "product_questions_tenant_product_code_idx";--> statement-breakpoint
DROP INDEX "product_questions_tenant_product_order_idx";--> statement-breakpoint
ALTER TABLE "product_questions" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "product_requirements" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "product_requirements" ALTER COLUMN "quantity" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "crm_product_type_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "minimum_selling_price" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "maximum_selling_price" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "product_questions" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "product_questions" ADD COLUMN "placeholder" varchar(150);--> statement-breakpoint
ALTER TABLE "product_questions" ADD COLUMN "help_text" varchar(500);--> statement-breakpoint
ALTER TABLE "product_requirement_answers" ADD COLUMN "value_timestamp" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD COLUMN "product_type_id" uuid;--> statement-breakpoint
ALTER TABLE "product_types" ADD CONSTRAINT "product_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_question_templates" ADD CONSTRAINT "product_question_templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_question_templates" ADD CONSTRAINT "product_question_templates_product_type_id_product_types_id_fk" FOREIGN KEY ("product_type_id") REFERENCES "public"."product_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_question_templates" ADD CONSTRAINT "product_question_templates_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_types_tenant_id_idx" ON "product_types" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_types_tenant_code_idx" ON "product_types" USING btree ("tenant_id","code") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "product_question_templates_tenant_product_type_idx" ON "product_question_templates" USING btree ("tenant_id","product_type_id");--> statement-breakpoint
CREATE INDEX "product_question_templates_tenant_product_idx" ON "product_question_templates" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_question_templates_tenant_product_type_active_idx" ON "product_question_templates" USING btree ("tenant_id","product_type_id") WHERE is_active = true and deleted_at is null and product_type_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "product_question_templates_tenant_product_active_idx" ON "product_question_templates" USING btree ("tenant_id","product_id") WHERE is_active = true and deleted_at is null and product_id is not null;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_crm_product_type_id_product_types_id_fk" FOREIGN KEY ("crm_product_type_id") REFERENCES "public"."product_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_template_id_product_question_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."product_question_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_requirements" ADD CONSTRAINT "product_requirements_product_type_id_product_types_id_fk" FOREIGN KEY ("product_type_id") REFERENCES "public"."product_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_tenant_crm_product_type_idx" ON "products" USING btree ("tenant_id","crm_product_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_questions_tenant_template_code_idx" ON "product_questions" USING btree ("tenant_id","template_id","question_code") WHERE "product_questions"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "product_questions_tenant_template_order_idx" ON "product_questions" USING btree ("tenant_id","template_id","display_order");--> statement-breakpoint
CREATE INDEX "product_requirements_tenant_product_type_idx" ON "product_requirements" USING btree ("tenant_id","product_type_id");