CREATE TABLE "visit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid,
	"household_id" uuid,
	"visit_date" date NOT NULL,
	"outcomes" text[] DEFAULT '{}'::text[] NOT NULL,
	"workers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"next_step" text,
	"next_step_due" date,
	"assigned_to" text,
	"source" text DEFAULT 'visitation_night' NOT NULL,
	"assurance" boolean,
	"salvation_record_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "visit_target" CHECK ("visit"."person_id" is not null or "visit"."household_id" is not null),
	CONSTRAINT "visit_source" CHECK (source in ('visitation_night','phone_call','church_service','bus_route','other'))
);
--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "follow_up_user_id" text;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "follow_up_step" text;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "follow_up_due" date;--> statement-breakpoint
ALTER TABLE "visit" ADD CONSTRAINT "visit_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit" ADD CONSTRAINT "visit_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "visit_person_id_visit_date_index" ON "visit" USING btree ("person_id","visit_date");--> statement-breakpoint
CREATE INDEX "visit_household_id_index" ON "visit" USING btree ("household_id");