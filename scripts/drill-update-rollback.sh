#!/usr/bin/env bash
# Checks deploy/update.sh and deploy/rollback.sh on a scratch clone with its own compose project:
# start a demo church, update to a tag (a pre-update backup, a new pinned image, healthy), add a
# person, roll back (previous image and code, the pre-update data: the new person is gone).
# Never touches a running MannaScript: own folder (.uptest), project (mannascript-uptest) and port.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
ROOT="$(pwd)"
WORK="$ROOT/.uptest"
PORT="${UPTEST_PORT:-3300}"
BASE="http://localhost:${PORT}"
PROJECT="mannascript-uptest"
rand() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }
step() { printf '\n== %s\n' "$*"; }
fail() { echo "UPDATE DRILL FAILED: $*" >&2; exit 1; }

rm -rf "$WORK"
git clone -q . .uptest
# The working copy's deploy files and scripts (they may not be committed yet).
cp -r deploy scripts docker-compose.yml Dockerfile "$WORK/"
cd "$WORK"
[ "$(pwd)" = "$WORK" ] || fail "not in the scratch folder"
git add -A && git -c user.email=drill@example.org -c user.name=Drill commit -qm "drill copy of the deploy scripts" || true
git tag v9999.1.0

{
	echo "COMPOSE_PROJECT_NAME=$PROJECT"
	echo "MANNASCRIPT_IMAGE=mannascript:uptest-old"
	echo "POSTGRES_PASSWORD=$(rand)"
	echo "APP_DB_PASSWORD=$(rand)"
	echo "AUTH_SECRET=$(rand)$(rand)"
	echo "BASE_URL=$BASE"
	echo "APP_PORT=$PORT"
	echo "CHURCH_NAME=Update Drill Baptist Church"
	echo "SEED_DEMO=true"
	echo "DEMO_PASSWORD=drill-password-1"
	echo "BACKUP_ENABLED=false"
} > .env
COMPOSE=(docker compose -p "$PROJECT")
cleanup() {
	status=$?
	if [ $status -ne 0 ]; then "${COMPOSE[@]}" logs --tail 60 app migrate || true; fi
	"${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	docker image rm -f mannascript:uptest-old mannascript:9999.1.0 >/dev/null 2>&1 || true
	cd "$ROOT"
	[ -n "${UPTEST_KEEP:-}" ] || rm -rf "$WORK"
	exit $status
}
trap cleanup EXIT

sign_in() {
	code="$(curl -s -o signin.html -w '%{http_code}' -c cookies.txt -b cookies.txt -H "Origin: $BASE" -H 'Accept: text/html' \
		--data-urlencode 'email=admin@example.org' --data-urlencode 'password=drill-password-1' "$BASE/sign-in")"
	[ "$code" = "303" ] || fail "sign-in returned $code"
}
people() {
	curl -fsS -b cookies.txt -H 'Accept: application/json' -o people.json "$BASE/api/v1/people"
	grep -o '"firstName"' people.json | wc -l | tr -d ' '
}

step "Starting the old version"
"${COMPOSE[@]}" up -d --build
for _ in $(seq 1 90); do curl -fsS "$BASE/healthz" -o h.json 2>/dev/null && break; sleep 2; done
sign_in
BEFORE="$(people)"
echo "people: $BEFORE"

step "deploy/update.sh v9999.1.0"
deploy/update.sh v9999.1.0
grep -q '^MANNASCRIPT_IMAGE=mannascript:9999.1.0$' .env || fail ".env was not pinned to the new image"
[ "$(docker inspect -f '{{.Config.Image}}' "$("${COMPOSE[@]}" ps -q app)")" = "mannascript:9999.1.0" ] || fail "app is not on the new image"
ls_backups="$("${COMPOSE[@]}" exec -T app ls /backups)"
echo "$ls_backups" | grep -q 'pre-update.dump' || fail "no pre-update backup"

step "A change after the update, then deploy/rollback.sh"
sign_in
curl -fsS -b cookies.txt -H "Origin: $BASE" -H 'Content-Type: application/json' -H 'Accept: application/json' -X POST \
	-d '{"firstName":"Rollback","lastName":"Sample"}' -o added.json "$BASE/api/v1/people"
[ "$(people)" = "$((BEFORE + 1))" ] || fail "the new person was not added"
deploy/rollback.sh
grep -q '^MANNASCRIPT_IMAGE=mannascript:uptest-old$' .env || fail ".env was not put back"
[ "$(docker inspect -f '{{.Config.Image}}' "$("${COMPOSE[@]}" ps -q app)")" = "mannascript:uptest-old" ] || fail "app is not on the old image"
sign_in
AFTER="$(people)"
echo "people after rollback: $AFTER"
[ "$AFTER" = "$BEFORE" ] || fail "rollback did not put back the pre-update data ($BEFORE before, $AFTER after)"

step "Update and rollback drill passed"
