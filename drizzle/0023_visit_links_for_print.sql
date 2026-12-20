ALTER TABLE "visit_link" ALTER COLUMN "worker_person_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_report" ALTER COLUMN "worker_person_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_link" ADD COLUMN "token_enc" text;--> statement-breakpoint
ALTER TABLE "visit_link" ADD COLUMN "source" text DEFAULT 'link' NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_report" ADD COLUMN "reporter_name" text;