#!/usr/bin/env bash
# Runs the MannaScript test suite inside Linux containers. Needs only Docker.
#   scripts/test.sh              unit + integration + end-to-end
#   scripts/test.sh unit         one group: unit | integration | e2e | check
#   scripts/test.sh integration tests/integration/roll.test.ts
#   scripts/test.sh --fresh     also wipes the cached node_modules (after a Node or pnpm change)
# node_modules (with the pnpm store) is kept in a named volume between runs, so installs are quick.
# The database is on tmpfs and goes away with its container.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
COMPOSE=(docker compose -f docker-compose.test.yml)
if [[ "${1:-}" == "--fresh" ]]; then
	shift
	"${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
fi
cleanup() { "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
# Leftovers from a run that was stopped before its own cleanup.
cleanup
"${COMPOSE[@]}" build --quiet tests
"${COMPOSE[@]}" run --rm tests bash scripts/test-in-container.sh "$@"
