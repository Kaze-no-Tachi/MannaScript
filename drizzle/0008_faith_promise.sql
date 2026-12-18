CREATE TABLE "faith_promise" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"giving_unit_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"amount_cents" bigint NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faith_promise_amount" CHECK ("faith_promise"."amount_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "fund" ADD COLUMN "faith_promise" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "faith_promise" ADD CONSTRAINT "faith_promise_giving_unit_id_giving_unit_id_fk" FOREIGN KEY ("giving_unit_id") REFERENCES "public"."giving_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "faith_promise_unit_year" ON "faith_promise" USING btree ("giving_unit_id","year");--> statement-breakpoint
CREATE INDEX "faith_promise_year_index" ON "faith_promise" USING btree ("year");--> statement-breakpoint
CREATE UNIQUE INDEX "fund_one_faith_promise" ON "fund" USING btree ("faith_promise") WHERE "fund"."faith_promise" and "fund"."deleted_at" is null;--> statement-breakpoint
-- An existing install whose missions fund is named for the faith promise gets it marked.
UPDATE "fund" SET "faith_promise" = true WHERE "id" = (SELECT "id" FROM "fund" WHERE "deleted_at" IS NULL AND "name" ILIKE '%faith promise%' ORDER BY "sort_order", "name" LIMIT 1);
