#!/usr/bin/env bash
# Runs the MannaScript test suite inside Linux containers. Needs only Docker.
#   scripts/test.sh              unit + integration + end-to-end
#   scripts/test.sh unit         one group: unit | integration | e2e | check
#   scripts/test.sh integration tests/integration/roll.test.ts
#   scripts/test.sh --fresh     also wipes the cached node_modules (after a Node or pnpm change)
#   scripts/test.sh --build     also runs the full Vite build check (slow; before a commit, and in CI)
# Flags go first: scripts/test.sh --build check
# node_modules (with the pnpm store) is kept in a named volume between runs, so installs are quick.
# The database is on tmpfs and goes away with its container.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
COMPOSE=(docker compose -f docker-compose.test.yml)
export BUILD_CHECK="${BUILD_CHECK:-0}"
[[ -n "${GITHUB_ACTIONS:-}" ]] && BUILD_CHECK=1
while [[ "${1:-}" == --* ]]; do
	case "$1" in
		--fresh) "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true ;;
		--build) BUILD_CHECK=1 ;;
		*) echo "unknown flag: $1" >&2; exit 2 ;;
	esac
	shift
done
cleanup() { "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
# Leftovers from a run that was stopped before its own cleanup.
cleanup
"${COMPOSE[@]}" build --quiet tests
"${COMPOSE[@]}" run --rm tests bash scripts/test-in-container.sh "$@"
