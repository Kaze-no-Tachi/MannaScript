ALTER TABLE "spiritual_record" ADD COLUMN "accepted" boolean;--> statement-breakpoint
-- Baptisms at another church for people received by letter (from a church of like faith) are accepted;
-- every other baptism elsewhere keeps needing the pastor's attention.
UPDATE "spiritual_record" s SET "accepted" = EXISTS (
	SELECT 1 FROM "membership_event" e
	WHERE e."person_id" = s."person_id" AND e."type" = 'received_letter' AND e."deleted_at" IS NULL
) WHERE s."type" = 'baptism' AND s."elsewhere";
