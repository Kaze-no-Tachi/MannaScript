CREATE TABLE "deposit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deposit_date" date NOT NULL,
	"account_name" text,
	"status" text DEFAULT 'open' NOT NULL,
	"bank_reference" text,
	"created_by" text NOT NULL,
	"deposited_by" text,
	"deposited_at" timestamp with time zone,
	"cash_cents" bigint,
	"check_cents" bigint,
	"difference_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_status" CHECK ("deposit"."status" in ('open','deposited'))
);
--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "deposit_id" uuid;--> statement-breakpoint
ALTER TABLE "giving_batch" ADD COLUMN "deposit_id" uuid;--> statement-breakpoint
CREATE INDEX "deposit_deposit_date_index" ON "deposit" USING btree ("deposit_date");--> statement-breakpoint
ALTER TABLE "contribution" ADD CONSTRAINT "contribution_deposit_id_deposit_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "giving_batch" ADD CONSTRAINT "giving_batch_deposit_id_deposit_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposit"("id") ON DELETE no action ON UPDATE no action;