#!/usr/bin/env bash
# End-to-end check of encrypted off-site backups and scripts/restore-offsite.sh, on Docker only:
#   1. a demo church stack with Adobe S3Mock standing in for R2 or B2, and an age key pair made for the run;
#   2. a backup through the app (encrypted and uploaded);
#   3. the church's volumes deleted (the S3 stand-in keeps the copy), as if the server were lost;
#   4. scripts/restore-offsite.sh with the private key, then the same people count and a sign-in.
# Runs in its own folder (.drill) under its own compose project name (mannascript-drill) and port,
# so it never touches a running MannaScript.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
ROOT="$(pwd)"
WORK="$ROOT/.drill"
PORT="${DRILL_PORT:-3200}"
BASE="http://localhost:${PORT}"
IMAGE="mannascript:drill"
PROJECT="mannascript-drill"
rand() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }
step() { printf '\n== %s\n' "$*"; }
fail() { echo "DRILL FAILED: $*" >&2; exit 1; }

step "Building the MannaScript image"
docker build -q -t "$IMAGE" . >/dev/null

rm -rf "$WORK" && mkdir -p "$WORK/scripts" "$WORK/keys"
cp docker-compose.yml Caddyfile "$WORK/"
cp scripts/restore-offsite.sh "$WORK/scripts/"
cd "$WORK"
[ "$(pwd)" = "$WORK" ] || fail "not in the drill folder"

{
	echo 'services:'
	echo '  s3:'
	echo '    image: adobe/s3mock:latest'
	echo '    environment:'
	echo '      COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS: church-backups'
	echo '      initialBuckets: church-backups'
} > docker-compose.override.yml

step "Making an age key pair (the private key stays in .drill/keys)"
docker run --rm "$IMAGE" node --input-type=module -e "const a = await import('age-encryption'); const i = await a.generateX25519Identity(); console.log(i); console.log(await a.identityToRecipient(i));" > keys/pair.txt
IDENTITY="$(sed -n 1p keys/pair.txt)"
RECIPIENT="$(sed -n 2p keys/pair.txt)"
printf '# MannaScript drill key\n%s\n' "$IDENTITY" > keys/mannascript-backup-key.txt
rm keys/pair.txt

{
	echo "COMPOSE_PROJECT_NAME=$PROJECT"
	echo "MANNASCRIPT_IMAGE=$IMAGE"
	echo "POSTGRES_PASSWORD=$(rand)"
	echo "APP_DB_PASSWORD=$(rand)"
	echo "AUTH_SECRET=$(rand)$(rand)"
	echo "BASE_URL=$BASE"
	echo "APP_PORT=$PORT"
	echo "CHURCH_NAME=Drill Baptist Church"
	echo "SEED_DEMO=true"
	echo "DEMO_PASSWORD=drill-password-1"
	echo "BACKUP_ENABLED=false"
	echo "S3_ENDPOINT=http://s3:9090"
	echo "S3_REGION=us-east-1"
	echo "S3_BUCKET=church-backups"
	echo "S3_ACCESS_KEY_ID=drill-access"
	echo "S3_SECRET_ACCESS_KEY=drill-secret-key-123"
	echo "S3_PREFIX=mannascript/"
	echo "BACKUP_AGE_RECIPIENT=$RECIPIENT"
} > .env

# Every compose command names the drill project explicitly, never the folder default.
COMPOSE=(docker compose -p "$PROJECT")
cleanup() {
	status=$?
	if [ $status -ne 0 ]; then "${COMPOSE[@]}" logs --tail 60 app migrate || true; fi
	"${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	cd "$ROOT"
	[ -n "${DRILL_KEEP:-}" ] || rm -rf "$WORK"
	exit $status
}
trap cleanup EXIT

wait_healthy() {
	for _ in $(seq 1 90); do
		state="$(docker inspect -f '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q app)" 2>/dev/null || echo starting)"
		[ "$state" = "healthy" ] && return 0
		sleep 2
	done
	fail "app did not become healthy"
}
sign_in() {
	rm -f cookies.txt
	code="$(curl -s -o signin.html -w '%{http_code}' -c cookies.txt -b cookies.txt -H "Origin: $BASE" -H 'Accept: text/html' \
		--data-urlencode 'email=admin@example.org' --data-urlencode 'password=drill-password-1' "$BASE/sign-in")"
	[ "$code" = "303" ] || fail "sign-in returned $code"
}
people() {
	curl -fsS -b cookies.txt -H 'Accept: application/json' -o people.json "$BASE/api/v1/people"
	grep -o '"firstName"' people.json | wc -l | tr -d ' '
}

step "Starting the demo church and the S3 stand-in"
"${COMPOSE[@]}" up -d
wait_healthy
sign_in
BEFORE="$(people)"
echo "people before: $BEFORE"

step "Backing up (encrypted, off-site)"
curl -fsS -b cookies.txt -H "Origin: $BASE" -H 'Content-Type: application/json' -H 'Accept: application/json' -X POST -d '{}' -o backup.json "$BASE/api/v1/backups"
grep -q '"uploaded":true' backup.json || fail "backup was not uploaded: $(cat backup.json)"
cat backup.json; echo
curl -fsS "$BASE/healthz"; echo

step "Losing the server: deleting the drill church's database, photos and backups"
"${COMPOSE[@]}" rm -sf app db >/dev/null
docker volume rm "${PROJECT}_pgdata" "${PROJECT}_photos" "${PROJECT}_backups" >/dev/null

step "scripts/restore-offsite.sh with the private key"
scripts/restore-offsite.sh keys/mannascript-backup-key.txt latest
wait_healthy
sign_in
AFTER="$(people)"
echo "people after: $AFTER"
[ "$BEFORE" = "$AFTER" ] || fail "people count changed: $BEFORE before, $AFTER after"
[ "$AFTER" -gt 0 ] || fail "no people after restore"

step "Drill passed"
