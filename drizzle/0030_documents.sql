CREATE TABLE "document" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid,
	"household_id" uuid,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"original_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" bigint NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"source" text DEFAULT 'upload' NOT NULL,
	"letter_log_id" uuid,
	"visibility" text DEFAULT 'people' NOT NULL,
	"uploaded_by" text,
	"uploaded_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" text,
	"delete_reason" text,
	"purged_at" timestamp with time zone,
	CONSTRAINT "document_storageKey_unique" UNIQUE("storage_key"),
	CONSTRAINT "document_source" CHECK ("document"."source" in ('upload','letter','letter_of_transfer')),
	CONSTRAINT "document_visibility" CHECK ("document"."visibility" in ('people','leaders','pastor')),
	CONSTRAINT "document_target" CHECK ("document"."person_id" is not null or "document"."household_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "storage_stat" (
	"day" date PRIMARY KEY NOT NULL,
	"values" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "letter_log" ADD COLUMN "merged" jsonb;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_letter_log_id_letter_log_id_fk" FOREIGN KEY ("letter_log_id") REFERENCES "public"."letter_log"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_person_id_index" ON "document" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "document_household_id_index" ON "document" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "document_letter_log_id_index" ON "document" USING btree ("letter_log_id");