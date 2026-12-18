CREATE TABLE "group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"description" text,
	"meeting_day" text,
	"meeting_time" text,
	"takes_attendance" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "group_kind" CHECK ("group"."kind" in ('class','ministry','committee','team','other'))
);
--> statement-breakpoint
CREATE TABLE "group_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"meeting_date" date NOT NULL,
	"present" boolean DEFAULT true NOT NULL,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"person_id" uuid,
	"user_id" text,
	"role" text DEFAULT 'member' NOT NULL,
	"joined_on" date,
	"left_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_member_who" CHECK ("group_member"."person_id" is not null or "group_member"."user_id" is not null),
	CONSTRAINT "group_member_role" CHECK ("group_member"."role" in ('leader','assistant','member'))
);
--> statement-breakpoint
ALTER TABLE "group_attendance" ADD CONSTRAINT "group_attendance_group_id_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_attendance" ADD CONSTRAINT "group_attendance_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_group_id_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_attendance_once" ON "group_attendance" USING btree ("group_id","person_id","meeting_date");--> statement-breakpoint
CREATE INDEX "group_attendance_group_id_meeting_date_index" ON "group_attendance" USING btree ("group_id","meeting_date");--> statement-breakpoint
CREATE INDEX "group_member_group_id_index" ON "group_member" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_member_person_id_index" ON "group_member" USING btree ("person_id");--> statement-breakpoint
-- Sunday school classes become groups of kind "class", keeping their ids.
INSERT INTO "group" ("id", "name", "kind", "takes_attendance", "created_at") SELECT "id", "name", 'class', true, "created_at" FROM "ss_class";--> statement-breakpoint
-- Teachers become leaders. A teacher's user account is linked to a person only sometimes, so the row keeps the user and, when known, the person.
INSERT INTO "group_member" ("group_id", "user_id", "person_id", "role") SELECT t."class_id", t."user_id", u."person_id", 'leader' FROM "ss_class_teacher" t JOIN "user" u ON u."id" = t."user_id";--> statement-breakpoint
-- Enrollments become members.
INSERT INTO "group_member" ("group_id", "person_id", "role") SELECT "class_id", "person_id", 'member' FROM "ss_enrollment";
