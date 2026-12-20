-- Global search (December 2026): case- and accent-insensitive matching on names and addresses.
-- unaccent and pg_trgm are trusted extensions, so the database owner (who runs migrations) can add them.
CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
-- unaccent() is not IMMUTABLE (it depends on a dictionary), so indexes use this wrapper that names it.
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
	LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
	AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS person_first_name_trgm ON person USING gin (f_unaccent(lower(coalesce(first_name, ''))) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS person_last_name_trgm ON person USING gin (f_unaccent(lower(coalesce(last_name, ''))) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS person_preferred_name_trgm ON person USING gin (f_unaccent(lower(coalesce(preferred_name, ''))) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS person_full_name_trgm ON person USING gin (f_unaccent(lower(coalesce(first_name || ' ' || last_name, ''))) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS household_name_trgm ON household USING gin (f_unaccent(lower(coalesce(name, ''))) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS household_address1_trgm ON household USING gin (f_unaccent(lower(coalesce(address1, ''))) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS household_city_trgm ON household USING gin (f_unaccent(lower(coalesce(city, ''))) gin_trgm_ops);
