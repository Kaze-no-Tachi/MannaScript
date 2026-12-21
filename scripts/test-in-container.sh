#!/usr/bin/env bash
# Runs inside the test container (see docker-compose.test.yml), started by scripts/test.sh.
#   First copies what changed from the repository (/repo) into the runner's own copy (/app), and at the end
#   copies back the files the run wrote. `halt` stops a run still going (scripts/test.sh on Ctrl+C).
#   all: two phases, each in parallel. 1) type check, unit tests, and the build check when BUILD_CHECK=1
#        (scripts/test.sh --build, or CI).
#        2) integration and end to end together: separate databases (mannascript_test and
#        mannascript_e2e), ports (5199 and 4173), data folders and Vite caches.
#   Output of each job goes to its own log, printed in order when the phase ends.
set -euo pipefail

PIDFILE=/tmp/ms-test.pid
STAMP=/tmp/ms-sync-stamp
# Stops the previous run in this container: its process group, then any test server it left behind.
halt_previous() {
	local pid
	pid=$(cat "$PIDFILE" 2>/dev/null || true)
	if [[ -n "$pid" && "$pid" != "$$" ]] && kill -0 "$pid" 2>/dev/null; then
		kill -TERM -- "-$pid" 2>/dev/null || true
		sleep 1
	fi
	pkill -KILL -f 'vitest|playwright|vite dev|chrom' 2>/dev/null || true
	rm -f "$PIDFILE"
}
if [[ "${1:-}" == halt ]]; then
	halt_previous
	exit 0
fi
# Its own process group, so halt can stop everything the run started.
if [[ -z "${MS_TEST_GROUP:-}" ]]; then MS_TEST_GROUP=1 exec setsid -w bash "$0" "$@"; fi
halt_previous
echo $$ >"$PIDFILE"
trap 'echo "Stopped: the run was halted (Ctrl+C, or a newer run started in this test stack)." >&2; exit 143' TERM

# Copies the repository into /app (generated folders and the runner's node_modules are left alone).
rsync -a --delete \
	--exclude=/node_modules --exclude=/.git --exclude=/.claude --exclude=/build --exclude=/.svelte-kit \
	--exclude=/test-results --exclude=/playwright-report --exclude=/prompts \
	--exclude=/.smoke --exclude=/.drill --exclude=/.uptest --exclude=/data --exclude=/backups --exclude=/photos \
	/repo/ /app/
touch "$STAMP"
# Copies back what the run wrote: screenshots and renders under docs/, snapshots under tests/, and the
# Playwright results. Only files changed since the copy in, so nothing edited in the repository meanwhile is undone.
copy_back() {
	local list=/tmp/ms-sync-out
	(cd /app && find docs tests static -newer "$STAMP" -type f 2>/dev/null) >"$list" || true
	if [[ -s "$list" ]]; then rsync -a --files-from="$list" /app/ /repo/; fi
	for d in test-results playwright-report; do
		if [[ -d /app/$d && /app/$d -nt "$STAMP" ]]; then rsync -a --delete "/app/$d/" "/repo/$d/"; fi
	done
	rm -f "$PIDFILE"
}
trap copy_back EXIT

cd /app
pnpm install --frozen-lockfile --prefer-offline --reporter=silent
pnpm exec svelte-kit sync >/dev/null
group="${1:-all}"
shift || true

run_e2e() {
	export E2E_DATABASE_URL="${DATABASE_URL%/*}/mannascript_e2e"
	export VITE_CACHE_DIR=node_modules/.vite-e2e
	psql "$TEST_DATABASE_ADMIN_URL" -qc "drop database if exists mannascript_e2e with (force)" -c "create database mannascript_e2e"
	pnpm exec playwright test "$@"
}
run_integration() {
	# One to three files: start only that many workers (each is a database and a dev server).
	local files=0 a
	for a in "$@"; do [[ $a == *.test.ts ]] && files=$((files + 1)); done
	if [[ -z "${INTEGRATION_WORKERS:-}" ]] && ((files > 0 && files < 4)); then export INTEGRATION_WORKERS=$files; fi
	VITE_CACHE_DIR=node_modules/.vite-integration pnpm exec vitest run --project integration "$@"
}

LOGS=/tmp/ms-test-logs
# Starts a job in the background, its output in $LOGS/<name>.log.
job() {
	local name=$1
	shift
	("$@") >"$LOGS/$name.log" 2>&1 &
	PIDS+=("$!")
	NAMES+=("$name")
}
# Waits for the phase's jobs, prints each log in order, fails if any job failed.
phase() {
	local failed=()
	for i in "${!PIDS[@]}"; do
		if wait "${PIDS[$i]}"; then STATUS[$i]=ok; else STATUS[$i]=FAILED; failed+=("${NAMES[$i]}"); fi
	done
	for i in "${!NAMES[@]}"; do
		echo "===== ${NAMES[$i]} (${STATUS[$i]}) ====="
		cat "$LOGS/${NAMES[$i]}.log"
	done
	PIDS=()
	NAMES=()
	STATUS=()
	if ((${#failed[@]})); then
		echo "Failed: ${failed[*]}" >&2
		exit 1
	fi
}

case "$group" in
	unit) pnpm exec vitest run --project unit "$@" ;;
	integration) run_integration "$@" ;;
	e2e) run_e2e "$@" ;;
	check)
		pnpm run check
		if [[ "${BUILD_CHECK:-0}" == 1 ]]; then pnpm run build:check; else echo "Build check skipped (scripts/test.sh --build runs it)."; fi
		;;
	all)
		rm -rf "$LOGS"
		mkdir -p "$LOGS"
		PIDS=()
		NAMES=()
		STATUS=()
		start=$SECONDS
		job check pnpm exec svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
		if [[ "${BUILD_CHECK:-0}" == 1 ]]; then job build pnpm run build:check; else echo "Build check skipped (scripts/test.sh --build runs it)."; fi
		job unit pnpm exec vitest run --project unit
		phase
		echo "Phase 1 took $((SECONDS - start))s."
		start=$SECONDS
		job integration run_integration
		job e2e run_e2e
		phase
		echo "Phase 2 took $((SECONDS - start))s."
		;;
	*) echo "unknown group: $group" >&2; exit 2 ;;
esac
