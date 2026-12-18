CREATE TABLE "statement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"giving_unit_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"data" jsonb NOT NULL,
	"total_cents" bigint NOT NULL,
	"emailed_at" timestamp with time zone,
	"email_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "statement_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"settings" jsonb NOT NULL,
	"statement_count" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"email_started_at" timestamp with time zone,
	"email_finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "statement" ADD CONSTRAINT "statement_run_id_statement_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."statement_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement" ADD CONSTRAINT "statement_giving_unit_id_giving_unit_id_fk" FOREIGN KEY ("giving_unit_id") REFERENCES "public"."giving_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "statement_run_id_index" ON "statement" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "statement_giving_unit_id_index" ON "statement" USING btree ("giving_unit_id");