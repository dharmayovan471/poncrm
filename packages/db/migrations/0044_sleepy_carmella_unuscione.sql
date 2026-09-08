ALTER TABLE "platform_users" ALTER COLUMN "preferences" SET DEFAULT '{"themeMode":"LIGHT","primaryTheme":"GRAY","accentColor":"RED","fontSize":"SMALL","density":"COMFORTABLE","borderRadius":"ROUNDED","cardStyle":"ELEVATED","menuStyle":"VERTICAL_SIDEBAR","language":"en"}'::jsonb;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "preferences" SET DEFAULT '{"themeMode":"LIGHT","primaryTheme":"GRAY","accentColor":"RED","fontSize":"SMALL","density":"COMFORTABLE","borderRadius":"ROUNDED","cardStyle":"ELEVATED","menuStyle":"VERTICAL_SIDEBAR","language":"en"}'::jsonb;--> statement-breakpoint

-- The column default only applies to rows created from here on. Existing
-- accounts already carry the previous defaults (Navy / Blue / Medium) written
-- into their own row, which is why the old theme kept coming back on login.
-- Each key is moved independently and ONLY when it still holds the old default
-- value, so an account that deliberately picked, say, Emerald keeps it.
UPDATE "users" SET "preferences" = jsonb_set("preferences", '{primaryTheme}', '"GRAY"') WHERE "preferences" ->> 'primaryTheme' = 'NAVY';--> statement-breakpoint
UPDATE "users" SET "preferences" = jsonb_set("preferences", '{accentColor}', '"RED"') WHERE "preferences" ->> 'accentColor' = 'BLUE';--> statement-breakpoint
UPDATE "users" SET "preferences" = jsonb_set("preferences", '{fontSize}', '"SMALL"') WHERE "preferences" ->> 'fontSize' = 'MEDIUM';--> statement-breakpoint

UPDATE "platform_users" SET "preferences" = jsonb_set("preferences", '{primaryTheme}', '"GRAY"') WHERE "preferences" ->> 'primaryTheme' = 'NAVY';--> statement-breakpoint
UPDATE "platform_users" SET "preferences" = jsonb_set("preferences", '{accentColor}', '"RED"') WHERE "preferences" ->> 'accentColor' = 'BLUE';--> statement-breakpoint
UPDATE "platform_users" SET "preferences" = jsonb_set("preferences", '{fontSize}', '"SMALL"') WHERE "preferences" ->> 'fontSize' = 'MEDIUM';