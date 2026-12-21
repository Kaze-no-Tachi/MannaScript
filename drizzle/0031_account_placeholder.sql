ALTER TABLE "person" ADD COLUMN "account_placeholder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Mark the stand-ins migration 0019 made for users who held visitation assignments but had no person:
-- it wrote one audit row for each (user_name 'migration 0019', a create of a person).
UPDATE "person" SET "account_placeholder" = true
WHERE "id"::text IN (
	SELECT "entity_id" FROM "audit_log"
	WHERE "user_name" = 'migration 0019' AND "action" = 'create' AND "entity" = 'person'
);
