#!/usr/bin/env bash
# Runs inside the test container (see docker-compose.test.yml).
set -euo pipefail
cd /app
pnpm install --frozen-lockfile --prefer-offline --reporter=silent
pnpm exec svelte-kit sync >/dev/null
group="${1:-all}"
shift || true

run_e2e() {
	export E2E_DATABASE_URL="${DATABASE_URL%/*}/mannascript_e2e"
	psql "$TEST_DATABASE_ADMIN_URL" -qc "drop database if exists mannascript_e2e with (force)" -c "create database mannascript_e2e"
	pnpm exec playwright test "$@"
}

case "$group" in
	unit) pnpm exec vitest run --project unit "$@" ;;
	integration) pnpm exec vitest run --project integration "$@" ;;
	e2e) run_e2e "$@" ;;
	check)
		pnpm run check
		pnpm run build:check
		;;
	all)
		pnpm run check
		pnpm run build:check
		pnpm exec vitest run
		run_e2e
		;;
	*) echo "unknown group: $group" >&2; exit 2 ;;
esac
