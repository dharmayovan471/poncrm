ALTER TABLE "product_questions" DROP CONSTRAINT "product_questions_product_id_products_id_fk";
--> statement-breakpoint
ALTER TABLE "product_questions" ALTER COLUMN "template_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "product_questions" DROP COLUMN "product_id";