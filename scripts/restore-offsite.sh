#!/usr/bin/env bash
# Restore an encrypted off-site backup into this MannaScript stack (a fresh one, or one being rebuilt).
#
#   scripts/restore-offsite.sh <path-to-age-private-key> [backup-name | latest]
#
# Run it from the MannaScript folder, with .env filled in (S3_*, POSTGRES_*, APP_DB_*), on the new
# server or a laptop. The private key is mounted read-only into a one-off container for the decrypt
# step and is never copied onto the server's disks. Afterwards, remove the key file from this machine
# if it is not where you normally keep it.
#
# Steps: start the database, run migrations, download and decrypt the backup into the backups volume,
# replace the database and photos with it, run migrations again (newer versions, and the app user's
# grants), then start everything.
set -euo pipefail

KEY="${1:?usage: scripts/restore-offsite.sh <age-private-key-file> [backup-name|latest]}"
WANT="${2:-latest}"
[ -f "$KEY" ] || { echo "No key file at $KEY" >&2; exit 2; }
[ -f .env ] || { echo "Run this from the MannaScript folder, with .env filled in." >&2; exit 2; }
KEY_ABS="$(cd "$(dirname "$KEY")" && pwd)/$(basename "$KEY")"
# Values from .env, read by name (docker compose's .env is not a shell script: values may have spaces).
envval() { sed -n "s/^$1=//p" .env | tail -n 1 | sed -e 's/[[:space:]][[:space:]]*#.*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
PGPW="$(envval POSTGRES_PASSWORD)"; [ -n "$PGPW" ] || { echo "Set POSTGRES_PASSWORD in .env" >&2; exit 2; }
PGUSER_="$(envval POSTGRES_USER)"; PGDB_="$(envval POSTGRES_DB)"
OWNER_URL="postgres://${PGUSER_:-mannascript}:${PGPW}@db:5432/${PGDB_:-mannascript}"

echo "== Stopping the app (the database keeps running)"
docker compose stop app >/dev/null 2>&1 || true
docker compose up -d db
docker compose run --rm migrate

echo "== Downloading and decrypting ${WANT}"
NAME="$(docker compose run --rm --no-deps -T \
	-v "${KEY_ABS}:/run/age-key.txt:ro" \
	--entrypoint node app scripts/restore-offsite.mjs "$WANT" /run/age-key.txt | tail -n 1 | tr -d '\r')"
[ -n "$NAME" ] || { echo "Nothing was downloaded." >&2; exit 1; }
echo "   backup: $NAME"

echo "== Replacing the database and photos with ${NAME}"
docker compose run --rm --no-deps -T -e OWNER_URL="$OWNER_URL" -e NAME="$NAME" --entrypoint sh app -c '
	set -e
	pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$OWNER_URL" "/backups/$NAME.dump"
	find /data/photos -mindepth 1 -delete
	tar -xzf "/backups/$NAME-photos.tar.gz" -C /data/photos
	if [ -f "/backups/$NAME-files.tar.gz" ]; then
		mkdir -p /data/files
		find /data/files -mindepth 1 -delete
		tar -xzf "/backups/$NAME-files.tar.gz" -C /data/files
	fi
'

echo "== Migrations and grants"
docker compose run --rm migrate

echo "== Starting MannaScript"
docker compose up -d
echo "Done. Sign in and spot-check a few records (docs/DEPLOY.md has a checklist)."
