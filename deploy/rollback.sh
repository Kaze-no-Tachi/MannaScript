#!/usr/bin/env bash
# Undo the last deploy/update.sh in one command (docs/DEPLOY.md, step 7):
#   deploy/rollback.sh
# Puts back the previous image and code, and the database and photos from the backup taken just
# before the update (an update may have changed the database). Anything entered since the update is
# lost, so roll back soon or not at all.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .last-update ] || { echo "No .last-update here: nothing to roll back." >&2; exit 2; }
. ./.last-update
# Values from .env, read by name (docker compose's .env is not a shell script: values may have spaces).
envval() { sed -n "s/^$1=//p" .env | tail -n 1 | sed -e 's/[[:space:]][[:space:]]*#.*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
PGPW="$(envval POSTGRES_PASSWORD)"; [ -n "$PGPW" ] || { echo "Set POSTGRES_PASSWORD in .env" >&2; exit 2; }
PGUSER_="$(envval POSTGRES_USER)"; PGDB_="$(envval POSTGRES_DB)"
OWNER_URL="postgres://${PGUSER_:-mannascript}:${PGPW}@db:5432/${PGDB_:-mannascript}"
PORT="$(envval APP_PORT)"; PORT="${PORT:-3000}"

echo "== Rolling back from ${NEW_IMAGE} to ${OLD_IMAGE}, data from ${BACKUP}"
docker compose stop app
git checkout --quiet "$OLD_REF"
sed -i "s|^MANNASCRIPT_IMAGE=.*|MANNASCRIPT_IMAGE=${OLD_IMAGE}|" .env
docker compose run --rm --no-deps -T -e OWNER_URL="$OWNER_URL" -e NAME="$BACKUP" --entrypoint sh app -c '
	set -e
	psql "$OWNER_URL" -v ON_ERROR_STOP=1 -c "drop schema if exists drizzle cascade"
	pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$OWNER_URL" "/backups/$NAME.dump"
	find /data/photos -mindepth 1 -delete
	tar -xzf "/backups/$NAME-photos.tar.gz" -C /data/photos
'
docker compose run --rm migrate
docker compose up -d
for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:${PORT}/healthz" && { echo; echo "Rolled back."; rm -f .last-update; exit 0; }; sleep 3; done
echo "Not healthy after the rollback. See: docker compose logs app" >&2
exit 1
