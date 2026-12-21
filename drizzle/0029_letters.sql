CREATE TABLE "letter_batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"template_version" integer NOT NULL,
	"per" text DEFAULT 'household' NOT NULL,
	"person_ids" uuid[] NOT NULL,
	"note" text,
	"ps" text,
	"event" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"body" text,
	"source" text DEFAULT 'person' NOT NULL,
	"created_by" text NOT NULL,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "letter_batch_per" CHECK ("letter_batch"."per" in ('household','person'))
);
--> statement-breakpoint
CREATE TABLE "letter_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"template_version" integer NOT NULL,
	"person_id" uuid,
	"household_id" uuid,
	"person_ids" uuid[] NOT NULL,
	"method" text NOT NULL,
	"note" text,
	"ps" text,
	"event" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"final_text" text,
	"visit_id" uuid,
	"created_by" text NOT NULL,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "letter_log_method" CHECK ("letter_log"."method" in ('printed','emailed')),
	CONSTRAINT "letter_log_target" CHECK ("letter_log"."person_id" is not null or "letter_log"."household_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "letter_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text,
	"name" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"closing" text DEFAULT 'In Christ,' NOT NULL,
	"signature_name" text DEFAULT '' NOT NULL,
	"signature_title" text DEFAULT '' NOT NULL,
	"signature_key" text,
	"allow_email" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "letter_template_version" (
	"template_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"body" text NOT NULL,
	"closing" text NOT NULL,
	"signature_name" text NOT NULL,
	"signature_title" text NOT NULL,
	"signature_key" text,
	"allow_email" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"created_by_name" text,
	CONSTRAINT "letter_template_version_template_id_version_pk" PRIMARY KEY("template_id","version")
);
--> statement-breakpoint
ALTER TABLE "visit" DROP CONSTRAINT "visit_source";--> statement-breakpoint
ALTER TABLE "letter_batch" ADD CONSTRAINT "letter_batch_template_id_letter_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."letter_template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letter_log" ADD CONSTRAINT "letter_log_batch_id_letter_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."letter_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letter_log" ADD CONSTRAINT "letter_log_template_id_letter_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."letter_template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letter_log" ADD CONSTRAINT "letter_log_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letter_log" ADD CONSTRAINT "letter_log_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letter_log" ADD CONSTRAINT "letter_log_visit_id_visit_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letter_template_version" ADD CONSTRAINT "letter_template_version_template_id_letter_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."letter_template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "letter_log_person_id_index" ON "letter_log" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "letter_log_household_id_index" ON "letter_log" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "letter_log_batch_id_index" ON "letter_log" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "letter_template_kind" ON "letter_template" USING btree ("kind") WHERE "letter_template"."kind" is not null;--> statement-breakpoint
ALTER TABLE "visit" ADD CONSTRAINT "visit_source" CHECK (source in ('visitation_night','phone_call','church_service','bus_route','other','letter'));--> statement-breakpoint
-- The starting letter templates (editable; all but Plain letter can be deleted). A blank signature name
-- signs with the pastor's name from Church details.
INSERT INTO "letter_template" ("kind", "name", "body", "allow_email", "signature_title") VALUES
('first_visit', 'First-time visitor', $t$Thank you for worshiping with us at {church_name} on {first_visit_date}. It was a joy to have you, and we hope you felt at home.

We would love to see you again. Our services are:
{service_times}

If we can pray for you or help your family in any way, please call the church office. We are glad to help.

{note}$t$, true, 'Pastor'),
('missed_you', 'We missed you', $t$We have missed you at {church_name}. You have been in our thoughts and prayers, and we wanted you to know that you are loved and always welcome here.

Our services are:
{service_times}

If there is anything we can do for you, or if you would like a visit, please call the church office. We look forward to seeing you soon.

{note}$t$, true, 'Pastor'),
('invited', 'You''re invited', $t$You are invited to **{event_name}** at {church_name}.

**{event_date} at {event_time}**
{event_place}

We would be glad to have you and your family with us, and you are welcome to bring a friend.

{note}$t$, true, 'Pastor'),
('plain', 'Plain letter', '', true, 'Pastor');
--> statement-breakpoint
INSERT INTO "letter_template_version" ("template_id", "version", "name", "body", "closing", "signature_name", "signature_title", "signature_key", "allow_email", "created_by_name")
SELECT "id", 1, "name", "body", "closing", "signature_name", "signature_title", "signature_key", "allow_email", 'MannaScript' FROM "letter_template";
