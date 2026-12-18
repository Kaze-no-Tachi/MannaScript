#!/usr/bin/env bash
# Runs the MannaScript test suite inside Linux containers. Needs only Docker.
#   scripts/test.sh              unit + integration + end-to-end
#   scripts/test.sh unit         one group: unit | integration | e2e | check
#   scripts/test.sh integration tests/integration/roll.test.ts
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
COMPOSE=(docker compose -f docker-compose.test.yml)
cleanup() { "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
"${COMPOSE[@]}" build tests
"${COMPOSE[@]}" run --rm tests bash scripts/test-in-container.sh "$@"
