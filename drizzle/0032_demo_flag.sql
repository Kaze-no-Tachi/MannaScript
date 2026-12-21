ALTER TABLE "assignment_notice" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deposit" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "envelope_assignment" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "faith_promise" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fund" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "giving_batch" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "giving_unit" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group_attendance" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group_member" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "household_history" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "household_tag" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "letter_batch" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "letter_log" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_event" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pastoral_note" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person_tag" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relationship" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "report" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_list" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service_count" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "spiritual_record" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ss_report" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "statement" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "statement_run" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tag" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "staff_without_person" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "visit" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_link" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_report" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Mark the demo church on installs that were seeded (SEED_DEMO=true). The seed runs in one transaction,
-- so every row it made carries that transaction's now(), the same instant as its own audit row
-- (action import, entity seed, meta.demo). A row is the demo's only when it has that timestamp, matches
-- the seed's fixtures (its surnames and households, example.org emails, 555-01 phones, "(sample)" groups,
-- its funds and its ten users), hangs off demo rows, and was not changed by hand afterwards (updated_at
-- or edited_at moved on). Everything else is real and is reported on Settings, Go live instead.
CREATE TEMP TABLE demo_seed AS
	SELECT "at" FROM "audit_log" WHERE "action" = 'import' AND "entity" = 'seed' AND "meta"->>'demo' = 'true' ORDER BY "id" LIMIT 1;--> statement-breakpoint
UPDATE "user" SET "demo" = true
WHERE EXISTS (SELECT 1 FROM demo_seed)
	AND "email" IN ('admin@example.org', 'pastor@example.org', 'clerk@example.org', 'treasurer@example.org', 'counter@example.org',
		'superintendent@example.org', 'teacher@example.org', 'deacon@example.org', 'visitation@example.org', 'usher@example.org');--> statement-breakpoint
UPDATE "household" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed)
	AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "name" IN (
		'Sampleton household', 'Demoford household', 'Testwell household', 'Mockley household', 'Fauxberg household',
		'Fictionson household', 'Pretendworth household', 'Dummyfield household', 'Placeholder household', 'Notreal household',
		'Inventon household', 'Madeupson household', 'Seedwell household', 'Fixturely household', 'Exampleton household',
		'Mockingdale household', 'Loremson household', 'Ipsumford household', 'Figmentine household', 'Phantomly household',
		'Simulacre household', 'Imaginary household', 'Fablesworth household', 'Storybook household', 'Lookalike household',
		'Lessonford household', 'Primerton household', 'Classworth household', 'Rollbook household', 'Chapterly household');--> statement-breakpoint
UPDATE "person" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed)
	AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND ("last_name" IN (
		'Sampleton', 'Demoford', 'Testwell', 'Mockley', 'Fauxberg', 'Fictionson', 'Pretendworth', 'Dummyfield', 'Placeholder', 'Notreal',
		'Inventon', 'Madeupson', 'Seedwell', 'Fixturely', 'Exampleton', 'Mockingdale', 'Loremson', 'Ipsumford', 'Figmentine', 'Phantomly',
		'Simulacre', 'Imaginary', 'Fablesworth', 'Storybook', 'Lookalike', 'Lessonford', 'Primerton', 'Classworth', 'Rollbook', 'Chapterly')
		OR ("first_name" = 'Demo' AND "last_name" IN ('Soul-winner', 'Pastor')))
	AND coalesce("email", '') ~ '^$|@example\.org$'
	AND coalesce("mobile_phone", '') ~ '^$|555-01';--> statement-breakpoint
UPDATE "household_history" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed)
	AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo") AND "household_id" IN (SELECT "id" FROM "household" WHERE "demo");--> statement-breakpoint
UPDATE "relationship" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed)
	AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo") AND "related_person_id" IN (SELECT "id" FROM "person" WHERE "demo");--> statement-breakpoint
UPDATE "membership_event" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo");--> statement-breakpoint
UPDATE "spiritual_record" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo");--> statement-breakpoint
UPDATE "pastoral_note" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo");--> statement-breakpoint
UPDATE "fund" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "code" IN ('TITHE', 'MISSIONS', 'BUILDING', 'BENEV', 'DESIG');--> statement-breakpoint
UPDATE "giving_unit" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND ("household_id" IN (SELECT "id" FROM "household" WHERE "demo") OR "person_id" IN (SELECT "id" FROM "person" WHERE "demo"));--> statement-breakpoint
UPDATE "envelope_assignment" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND "giving_unit_id" IN (SELECT "id" FROM "giving_unit" WHERE "demo");--> statement-breakpoint
UPDATE "contribution" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "fund_id" IN (SELECT "id" FROM "fund" WHERE "demo")
	AND ("giving_unit_id" IS NULL OR "giving_unit_id" IN (SELECT "id" FROM "giving_unit" WHERE "demo"))
	AND "batch_id" IS NULL AND "deposit_id" IS NULL;--> statement-breakpoint
UPDATE "faith_promise" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND "updated_at" = "created_at"
	AND "giving_unit_id" IN (SELECT "id" FROM "giving_unit" WHERE "demo");--> statement-breakpoint
UPDATE "group" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "name" LIKE '%(sample)';--> statement-breakpoint
UPDATE "group_member" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND "group_id" IN (SELECT "id" FROM "group" WHERE "demo")
	AND ("person_id" IS NULL OR "person_id" IN (SELECT "id" FROM "person" WHERE "demo"))
	AND ("user_id" IS NULL OR "user_id" IN (SELECT "id" FROM "user" WHERE "demo"));--> statement-breakpoint
UPDATE "group_attendance" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND "group_id" IN (SELECT "id" FROM "group" WHERE "demo")
	AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo");--> statement-breakpoint
UPDATE "ss_report" SET "demo" = true
WHERE "submitted_at" = (SELECT "at" FROM demo_seed) AND "edited_at" IS NULL AND "group_id" IN (SELECT "id" FROM "group" WHERE "demo");--> statement-breakpoint
UPDATE "service_count" SET "demo" = true
WHERE "entered_at" = (SELECT "at" FROM demo_seed) AND "edited_at" IS NULL AND "entered_by_person_id" IS NULL AND "pass_device_id" IS NULL
	AND ("entered_by" IS NULL OR "entered_by" IN (SELECT "id" FROM "user" WHERE "demo"));--> statement-breakpoint
UPDATE "visit" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "person_id" IN (SELECT "id" FROM "person" WHERE "demo");--> statement-breakpoint
UPDATE "report" SET "demo" = true
WHERE "created_at" = (SELECT "at" FROM demo_seed) AND ("updated_at" = "created_at" OR "deleted_at" IS NOT NULL)
	AND "owner_user_id" IN (SELECT "id" FROM "user" WHERE "demo");--> statement-breakpoint
INSERT INTO "setting" ("key", "value") SELECT 'demo_seed', jsonb_build_object('at', "at") FROM demo_seed
	ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "audit_log" ("user_name", "action", "entity", "meta")
SELECT 'migration 0032', 'update', 'demo', jsonb_build_object(
	'marked', true,
	'seededAt', (SELECT "at" FROM demo_seed),
	'users', (SELECT count(*) FROM "user" WHERE "demo"),
	'households', (SELECT count(*) FROM "household" WHERE "demo"),
	'people', (SELECT count(*) FROM "person" WHERE "demo"),
	'gifts', (SELECT count(*) FROM "contribution" WHERE "demo"),
	'funds', (SELECT count(*) FROM "fund" WHERE "demo"),
	'givingUnits', (SELECT count(*) FROM "giving_unit" WHERE "demo"),
	'groups', (SELECT count(*) FROM "group" WHERE "demo"),
	'visits', (SELECT count(*) FROM "visit" WHERE "demo"),
	'attendance', (SELECT count(*) FROM "group_attendance" WHERE "demo"),
	'serviceCounts', (SELECT count(*) FROM "service_count" WHERE "demo"),
	'classReports', (SELECT count(*) FROM "ss_report" WHERE "demo"),
	'spiritualRecords', (SELECT count(*) FROM "spiritual_record" WHERE "demo"),
	'membershipEvents', (SELECT count(*) FROM "membership_event" WHERE "demo"),
	'reports', (SELECT count(*) FROM "report" WHERE "demo"))
WHERE EXISTS (SELECT 1 FROM demo_seed);--> statement-breakpoint
DROP TABLE demo_seed;
