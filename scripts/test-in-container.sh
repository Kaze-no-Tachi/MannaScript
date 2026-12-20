#!/usr/bin/env bash
# Runs inside the test container (see docker-compose.test.yml).
#   all: two phases, each in parallel. 1) type check, unit tests, and the build check when BUILD_CHECK=1
#        (scripts/test.sh --build, or CI).
#        2) integration and end to end together: separate databases (mannascript_test and
#        mannascript_e2e), ports (5199 and 4173), data folders and Vite caches.
#   Output of each job goes to its own log, printed in order when the phase ends.
set -euo pipefail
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
