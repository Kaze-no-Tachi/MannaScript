ALTER TABLE "group" DROP CONSTRAINT "group_kind";--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "follow_up_person_id" uuid;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "follow_up_team_id" uuid;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "visitation_worker" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "worker_phone" text;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "worker_email" text;--> statement-breakpoint
ALTER TABLE "visit" ADD COLUMN "assigned_person_id" uuid;--> statement-breakpoint
ALTER TABLE "visit" ADD COLUMN "assigned_team_id" uuid;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_follow_up_person_id_person_id_fk" FOREIGN KEY ("follow_up_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_follow_up_team_id_group_id_fk" FOREIGN KEY ("follow_up_team_id") REFERENCES "public"."group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit" ADD CONSTRAINT "visit_assigned_person_id_person_id_fk" FOREIGN KEY ("assigned_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit" ADD CONSTRAINT "visit_assigned_team_id_group_id_fk" FOREIGN KEY ("assigned_team_id") REFERENCES "public"."group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_kind" CHECK ("group"."kind" in ('class','ministry','committee','team','visitation','other'));--> statement-breakpoint
-- Follow-up assignments move from users to people (visitation workers). Each user who holds an
-- assignment is mapped to their linked person. A user with no linked person gets one, created from the
-- user's name and linked, so no assignment is lost. Every person created and every user still without a
-- person is written to the audit log: that is the migration report (entity 'migration').
DO $$
DECLARE
	u record;
	pid uuid;
	first text;
	last text;
	created_people jsonb := '[]'::jsonb;
	unlinked jsonb := '[]'::jsonb;
	moved_people int;
	moved_visits int;
BEGIN
	FOR u IN
		SELECT us.id, us.name FROM "user" us
		WHERE us.person_id IS NULL
			AND (us.id IN (SELECT follow_up_user_id FROM person WHERE follow_up_user_id IS NOT NULL)
				OR us.id IN (SELECT assigned_to FROM visit WHERE assigned_to IS NOT NULL))
	LOOP
		first := split_part(trim(u.name), ' ', 1);
		last := nullif(trim(substr(trim(u.name), length(first) + 1)), '');
		INSERT INTO person (first_name, last_name, non_member_status, visitation_worker)
			VALUES (first, coalesce(last, first), 'attender', true) RETURNING id INTO pid;
		UPDATE "user" SET person_id = pid WHERE id = u.id;
		INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, after, meta)
			VALUES (NULL, 'migration 0019', 'create', 'person', pid::text,
				jsonb_build_object('id', pid, 'firstName', first, 'lastName', coalesce(last, first)),
				jsonb_build_object('reason', 'linked person for a user who held visitation assignments', 'userId', u.id, 'userName', u.name));
		created_people := created_people || jsonb_build_object('userId', u.id, 'userName', u.name, 'personId', pid);
	END LOOP;

	UPDATE person p SET follow_up_person_id = us.person_id FROM "user" us WHERE us.id = p.follow_up_user_id;
	GET DIAGNOSTICS moved_people = ROW_COUNT;
	UPDATE visit v SET assigned_person_id = us.person_id FROM "user" us WHERE us.id = v.assigned_to;
	GET DIAGNOSTICS moved_visits = ROW_COUNT;
	-- Whoever held an assignment is a visitation worker.
	UPDATE person SET visitation_worker = true
		WHERE id IN (SELECT follow_up_person_id FROM person WHERE follow_up_person_id IS NOT NULL UNION SELECT assigned_person_id FROM visit WHERE assigned_person_id IS NOT NULL);

	-- Users who can log visits but have no person record: they are workers only once linked to one.
	SELECT coalesce(jsonb_agg(jsonb_build_object('userId', us.id, 'userName', us.name) ORDER BY us.name), '[]'::jsonb) INTO unlinked
	FROM "user" us
	WHERE us.person_id IS NULL AND us.active
		AND EXISTS (SELECT 1 FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_id = us.id AND 'visitation.log' = ANY(r.permissions));

	INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, meta)
		VALUES (NULL, 'migration 0019', 'update', 'migration', '0019_visitation_workers',
			jsonb_build_object('assignmentsMovedOnPeople', moved_people, 'assignmentsMovedOnVisits', moved_visits,
				'peopleCreatedForUsers', created_people, 'visitationUsersWithoutPerson', unlinked));
	IF jsonb_array_length(unlinked) > 0 THEN
		RAISE NOTICE 'Visitation users with no linked person (link one in Settings, Users): %', unlinked;
	END IF;
END $$;
