CREATE TABLE "giving_batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_date" date NOT NULL,
	"label" text NOT NULL,
	"expected_cash_cents" bigint DEFAULT 0 NOT NULL,
	"expected_check_cents" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"opened_by" text NOT NULL,
	"second_counter_user_id" text,
	"second_counter_name" text,
	"second_signed_at" timestamp with time zone,
	"closed_by" text,
	"closed_at" timestamp with time zone,
	"reopen_count" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giving_batch_status" CHECK ("giving_batch"."status" in ('open','closed'))
);
--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "entry_id" uuid;--> statement-breakpoint
CREATE INDEX "giving_batch_batch_date_index" ON "giving_batch" USING btree ("batch_date");--> statement-breakpoint
ALTER TABLE "contribution" ADD CONSTRAINT "contribution_batch_id_giving_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."giving_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contribution_batch_id_index" ON "contribution" USING btree ("batch_id");