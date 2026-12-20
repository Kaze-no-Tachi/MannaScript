-- No rebaptism (December 2026): a baptism at another church is just a baptism record with that church's name.
-- Existing baptism records stay, with their church name; only the accepted / needs baptism here flag goes.
ALTER TABLE "spiritual_record" DROP COLUMN "accepted";