CREATE TABLE "pass_device" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"last_used_at" timestamp with time zone,
	"last_ip" text,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	CONSTRAINT "pass_device_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "pass_login" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"sent_to" text,
	"created_by" text,
	"request_ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"device_id" uuid,
	CONSTRAINT "pass_login_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "service" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"weekday" integer NOT NULL,
	"time" text NOT NULL,
	"sunday_school" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_weekday" CHECK ("service"."weekday" between 0 and 6),
	CONSTRAINT "service_time" CHECK ("service"."time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
--> statement-breakpoint
CREATE TABLE "service_count" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid,
	"special_name" text,
	"count_date" date NOT NULL,
	"total" integer NOT NULL,
	"children" integer,
	"visitors" integer,
	"note" text,
	"entered_by" text,
	"entered_by_person_id" uuid,
	"pass_device_id" uuid,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_by" text,
	"edited_by_person_id" uuid,
	"edited_at" timestamp with time zone,
	CONSTRAINT "service_count_what" CHECK (("service_count"."service_id" is null) <> ("service_count"."special_name" is null)),
	CONSTRAINT "service_count_numbers" CHECK ("service_count"."total" >= 0 and coalesce("service_count"."children", 0) >= 0 and coalesce("service_count"."visitors", 0) >= 0)
);
--> statement-breakpoint
CREATE TABLE "ss_department" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"audience" text NOT NULL,
	"age_min" integer,
	"age_max" integer,
	"grade_min" integer,
	"grade_max" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ss_department_audience" CHECK ("ss_department"."audience" in ('children','youth','adult'))
);
--> statement-breakpoint
CREATE TABLE "ss_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"report_date" date NOT NULL,
	"enrolled" integer NOT NULL,
	"present" integer NOT NULL,
	"visitors" integer DEFAULT 0 NOT NULL,
	"bibles" integer,
	"offering_cents" bigint,
	"note" text,
	"submitted_by" text,
	"submitted_by_person_id" uuid,
	"pass_device_id" uuid,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_by" text,
	"edited_by_person_id" uuid,
	"edited_at" timestamp with time zone,
	CONSTRAINT "ss_report_counts" CHECK ("ss_report"."enrolled" >= 0 and "ss_report"."present" >= 0 and "ss_report"."visitors" >= 0 and coalesce("ss_report"."bibles", 0) >= 0 and coalesce("ss_report"."offering_cents", 0) >= 0)
);
--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "department_id" uuid;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "age_min" integer;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "age_max" integer;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "grade_min" integer;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "grade_max" integer;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "gender" text;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "room" text;--> statement-breakpoint
ALTER TABLE "group_member" ADD COLUMN "substitute" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "usher" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "school_grade" integer;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "school_grade_year" integer;--> statement-breakpoint
ALTER TABLE "pass_device" ADD CONSTRAINT "pass_device_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass_login" ADD CONSTRAINT "pass_login_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass_login" ADD CONSTRAINT "pass_login_device_id_pass_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."pass_device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_count" ADD CONSTRAINT "service_count_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_count" ADD CONSTRAINT "service_count_entered_by_person_id_person_id_fk" FOREIGN KEY ("entered_by_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_count" ADD CONSTRAINT "service_count_pass_device_id_pass_device_id_fk" FOREIGN KEY ("pass_device_id") REFERENCES "public"."pass_device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_count" ADD CONSTRAINT "service_count_edited_by_person_id_person_id_fk" FOREIGN KEY ("edited_by_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss_report" ADD CONSTRAINT "ss_report_group_id_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss_report" ADD CONSTRAINT "ss_report_submitted_by_person_id_person_id_fk" FOREIGN KEY ("submitted_by_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss_report" ADD CONSTRAINT "ss_report_pass_device_id_pass_device_id_fk" FOREIGN KEY ("pass_device_id") REFERENCES "public"."pass_device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss_report" ADD CONSTRAINT "ss_report_edited_by_person_id_person_id_fk" FOREIGN KEY ("edited_by_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pass_device_person_id_index" ON "pass_device" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "pass_login_person_id_index" ON "pass_login" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "pass_login_sent_to_created_at_index" ON "pass_login" USING btree ("sent_to","created_at");--> statement-breakpoint
CREATE INDEX "pass_login_request_ip_created_at_index" ON "pass_login" USING btree ("request_ip","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "service_one_sunday_school" ON "service" USING btree ("sunday_school") WHERE "service"."sunday_school";--> statement-breakpoint
CREATE UNIQUE INDEX "service_count_once" ON "service_count" USING btree ("service_id","count_date") WHERE "service_count"."service_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "service_count_special_once" ON "service_count" USING btree ("special_name","count_date") WHERE "service_count"."special_name" is not null;--> statement-breakpoint
CREATE INDEX "service_count_count_date_index" ON "service_count" USING btree ("count_date");--> statement-breakpoint
CREATE UNIQUE INDEX "ss_report_once" ON "ss_report" USING btree ("group_id","report_date");--> statement-breakpoint
CREATE INDEX "ss_report_report_date_index" ON "ss_report" USING btree ("report_date");--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_department_id_ss_department_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."ss_department"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_department_id_index" ON "group" USING btree ("department_id");--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_gender" CHECK ("group"."gender" is null or "group"."gender" in ('male','female'));--> statement-breakpoint
-- Defaults (all editable). Grade 0 is kindergarten. Adults has no range: adult classes are by choice.
INSERT INTO "ss_department" ("name", "sort_order", "audience", "age_min", "age_max", "grade_min", "grade_max") VALUES
	('Nursery', 1, 'children', 0, 3, NULL, NULL),
	('Beginners', 2, 'children', 4, 5, NULL, NULL),
	('Primary', 3, 'children', NULL, NULL, 1, 3),
	('Juniors', 4, 'children', NULL, NULL, 4, 6),
	('Teens', 5, 'youth', NULL, NULL, 7, 12),
	('Adults', 6, 'adult', NULL, NULL, NULL, NULL);--> statement-breakpoint
INSERT INTO "service" ("name", "weekday", "time", "sunday_school", "sort_order") VALUES
	('Sunday school', 0, '09:45', true, 1),
	('Sunday morning', 0, '10:45', false, 2),
	('Sunday evening', 0, '18:00', false, 3),
	('Wednesday evening', 3, '19:00', false, 4);
