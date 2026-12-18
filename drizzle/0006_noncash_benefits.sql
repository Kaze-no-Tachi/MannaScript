ALTER TABLE "contribution" ADD COLUMN "noncash_estimate" text;--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "benefit_description" text;--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "benefit_value_cents" bigint;--> statement-breakpoint
ALTER TABLE "contribution" ADD COLUMN "benefit_token" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contribution" ADD CONSTRAINT "contribution_noncash_estimate" CHECK ("contribution"."noncash_estimate" is null or "contribution"."noncash_estimate" in ('under_500','500_5000','over_5000'));--> statement-breakpoint
ALTER TABLE "contribution" ADD CONSTRAINT "contribution_benefit" CHECK ("contribution"."benefit_value_cents" is null or ("contribution"."benefit_value_cents" >= 0 and "contribution"."benefit_description" is not null));