#!/usr/bin/env bash
# Docker smoke test: builds and starts the real stack on clean volumes, waits for it to be healthy,
# signs in as the seeded administrator, loads the members list, then shuts everything down.
# Uses its own project name and port, so it never touches a running MannaScript.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

PROJECT=mannascript-smoke
PORT="${SMOKE_PORT:-3100}"
BASE="http://localhost:${PORT}"
WORK=".smoke"
rm -rf "$WORK" && mkdir -p "$WORK"
ENV_FILE="$WORK/smoke.env"
JAR="$WORK/cookies.txt"
rand() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }

cat > "$ENV_FILE" <<EOF
POSTGRES_PASSWORD=$(rand)
APP_DB_PASSWORD=$(rand)
AUTH_SECRET=$(rand)$(rand)
BASE_URL=$BASE
APP_PORT=$PORT
CHURCH_NAME=Smoke Test Baptist Church
SEED_DEMO=true
DEMO_PASSWORD=smoke-password-1
BACKUP_ENABLED=false
EOF

COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE")
cleanup() {
	status=$?
	if [ $status -ne 0 ]; then
		echo "--- app logs ---"
		"${COMPOSE[@]}" logs --tail 80 app migrate || true
	fi
	"${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	# SMOKE_KEEP=1 keeps the scratch folder (the rendered PDFs) for a look afterward.
	[ -n "${SMOKE_KEEP:-}" ] || rm -rf "$WORK"
	exit $status
}
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { echo "SMOKE TEST FAILED: $*" >&2; exit 1; }

step "Starting from clean volumes"
"${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
"${COMPOSE[@]}" up -d --build

step "Waiting for the app to be healthy"
for i in $(seq 1 90); do
	state="$(docker inspect -f '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q app)" 2>/dev/null || echo starting)"
	[ "$state" = "healthy" ] && break
	[ "$i" = 90 ] && fail "app did not become healthy (last state: $state)"
	sleep 2
done
curl -fsS "$BASE/api/health" >/dev/null || fail "health endpoint did not answer"
echo "healthy"

step "Signing in as the seeded administrator"
code="$(curl -s -o "$WORK/signin.html" -w '%{http_code}' -c "$JAR" -b "$JAR" \
	-H "Origin: $BASE" -H 'Accept: text/html' \
	--data-urlencode 'email=admin@example.org' --data-urlencode 'password=smoke-password-1' --data-urlencode 'next=/members' \
	"$BASE/sign-in")"
[ "$code" = "303" ] || fail "sign-in returned $code"
echo "signed in"

step "Loading the members list"
code="$(curl -sS -b "$JAR" -H 'Accept: text/html' -o "$WORK/members.html" -w '%{http_code}' "$BASE/members")" || fail "members page did not load"
[ "$code" = "200" ] || fail "members page returned $code"
# Read from files, not pipes: with pipefail, grep -q closing a pipe early counts as a failure.
grep -q '<title>Members' "$WORK/members.html" || fail "members page did not render"
count="$(grep -o -m1 '[0-9]* people\.' "$WORK/members.html" || true)"
[ -n "$count" ] || fail "members page shows no people count"
echo "members list loaded: $count"
curl -fsS -b "$JAR" -H 'Accept: application/json' -o "$WORK/people.json" "$BASE/api/v1/people" || fail "people API failed"
grep -q '"firstName"' "$WORK/people.json" || fail "people API returned no people"

step "The visitation sheet renders"
curl -fsS -b "$JAR" -o "$WORK/visitation-sheet.pdf" "$BASE/api/v1/pdf/visitation-sheet" || fail "visitation sheet failed"
head -c 5 "$WORK/visitation-sheet.pdf" > "$WORK/magic"
grep -q '%PDF-' "$WORK/magic" || fail "visitation sheet is not a PDF"

step "Memory in use"
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' $("${COMPOSE[@]}" ps -q) || true

step "Smoke test passed"
