CREATE TYPE "public"."customer_category" AS ENUM('NEW_CUSTOMER', 'EX_CUSTOMER', 'REPEAT_LEAD');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "customer_category" "customer_category";--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "customer_category" "customer_category";