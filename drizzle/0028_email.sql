CREATE TABLE "assignment_notice" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"worker_person_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"step" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "email_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"to" text NOT NULL,
	"email_key" text NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"caused_by_user_id" text,
	"caused_by_name" text,
	"recipient" text,
	CONSTRAINT "email_log_status" CHECK ("email_log"."status" in ('queued','sent','retrying','failed'))
);
--> statement-breakpoint
CREATE TABLE "email_opt_out" (
	"recipient" text NOT NULL,
	"email_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_opt_out_recipient_email_key_pk" PRIMARY KEY("recipient","email_key")
);
--> statement-breakpoint
ALTER TABLE "assignment_notice" ADD CONSTRAINT "assignment_notice_worker_person_id_person_id_fk" FOREIGN KEY ("worker_person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_notice" ADD CONSTRAINT "assignment_notice_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignment_notice_worker_person_id_index" ON "assignment_notice" USING btree ("worker_person_id") WHERE "assignment_notice"."sent_at" is null;--> statement-breakpoint
CREATE INDEX "email_log_created_at_index" ON "email_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "email_log_email_key_created_at_index" ON "email_log" USING btree ("email_key","created_at");