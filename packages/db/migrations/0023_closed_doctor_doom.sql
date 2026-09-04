CREATE TYPE "public"."follow_up_type" AS ENUM('CALL', 'EMAIL', 'VISIT');--> statement-breakpoint
ALTER TABLE "lead_follow_ups" ADD COLUMN "follow_up_type" "follow_up_type" DEFAULT 'CALL' NOT NULL;