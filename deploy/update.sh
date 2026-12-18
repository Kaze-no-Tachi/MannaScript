#!/usr/bin/env bash
# Update MannaScript to a release tag (docs/DEPLOY.md, step 7):
#   deploy/update.sh v2027.1.0
# Takes a backup first, checks out the tag, builds it under a pinned image name, restarts, and checks
# /healthz. Remembers the previous image, code and backup in .last-update for deploy/rollback.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="${1:?usage: deploy/update.sh <release tag, for example v2027.1.0>}"
[ -f .env ] || { echo "Run from the MannaScript folder with .env filled in." >&2; exit 2; }
# Values from .env, read by name (docker compose's .env is not a shell script: values may have spaces).
envval() { sed -n "s/^$1=//p" .env | tail -n 1 | sed -e 's/[[:space:]][[:space:]]*#.*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
OLD_IMAGE="$(envval MANNASCRIPT_IMAGE)"; OLD_IMAGE="${OLD_IMAGE:-mannascript:local}"
NEW_IMAGE="mannascript:${TAG#v}"
OLD_REF="$(git rev-parse HEAD)"
PORT="$(envval APP_PORT)"; PORT="${PORT:-3000}"

health() {
	for _ in $(seq 1 60); do
		curl -fsS "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 && return 0
		sleep 3
	done
	return 1
}

echo "== Backup before the update"
BACKUP="$(docker compose exec -T app sh -c '
	set -e
	name="mannascript-$(date -u +%Y%m%d-%H%M%S)-pre-update"
	pg_dump --format=custom --no-owner --no-privileges --exclude-schema=pgboss --file="/backups/$name.dump" --dbname="$DATABASE_URL"
	tar -czf "/backups/$name-photos.tar.gz" -C /data/photos .
	echo "$name"' | tail -n 1 | tr -d '\r')"
[ -n "$BACKUP" ] || { echo "The backup failed; nothing was changed." >&2; exit 1; }
echo "   $BACKUP"

echo "== Building ${TAG} as ${NEW_IMAGE}"
git fetch --tags --quiet || true
git checkout --quiet "$TAG"
MANNASCRIPT_IMAGE="$NEW_IMAGE" docker compose build --quiet app migrate
printf 'OLD_IMAGE=%s\nNEW_IMAGE=%s\nBACKUP=%s\nOLD_REF=%s\n' "$OLD_IMAGE" "$NEW_IMAGE" "$BACKUP" "$OLD_REF" > .last-update
if grep -q '^MANNASCRIPT_IMAGE=' .env; then sed -i "s|^MANNASCRIPT_IMAGE=.*|MANNASCRIPT_IMAGE=${NEW_IMAGE}|" .env; else echo "MANNASCRIPT_IMAGE=${NEW_IMAGE}" >> .env; fi

echo "== Restarting on ${NEW_IMAGE}"
docker compose up -d
if health; then
	echo "== Healthy:"; curl -fsS "http://127.0.0.1:${PORT}/healthz"; echo
else
	echo "MannaScript did not come back healthy. Undo with: deploy/rollback.sh" >&2
	exit 1
fi
