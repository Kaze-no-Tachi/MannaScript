#!/usr/bin/env bash
# Runs the MannaScript test suite inside Linux containers. Needs only Docker.
#   scripts/test.sh              unit + integration + end-to-end
#   scripts/test.sh unit         one group: unit | integration | e2e | check
#   scripts/test.sh integration tests/integration/groups.test.ts
#   scripts/test.sh stop         stops the test containers
#   scripts/test.sh --fresh      starts over with new containers and an empty node_modules cache (after a Node or pnpm change)
#   scripts/test.sh --build      also runs the full Vite build check (slow; before a commit, and in CI)
# Flags go first: scripts/test.sh --build check
#
# A warm stack: the database and the runner stay up between runs. The runner keeps its own copy of the
# source in /app; each run copies in only the files that changed in the repository (mounted at /repo) and
# copies back what the run wrote (screenshots under docs/, snapshots under tests/, test-results/).
# Databases are still made fresh on every run, on tmpfs. node_modules (with the pnpm store) is a named volume.
# One run at a time per COMPOSE_PROJECT_NAME: starting a run stops one still going in the same stack.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
# Without build attestations an unchanged image keeps its ID, so the runner is not recreated on every run.
export BUILDX_NO_DEFAULT_ATTESTATIONS=1
COMPOSE=(docker compose -f docker-compose.test.yml)
BUILD_CHECK="${BUILD_CHECK:-0}"
[[ -n "${GITHUB_ACTIONS:-}" ]] && BUILD_CHECK=1
while [[ "${1:-}" == --* ]]; do
	case "$1" in
		--fresh) "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true ;;
		--build) BUILD_CHECK=1 ;;
		*) echo "unknown flag: $1" >&2; exit 2 ;;
	esac
	shift
done
if [[ "${1:-}" == stop ]]; then
	"${COMPOSE[@]}" down --remove-orphans
	exit
fi

"${COMPOSE[@]}" build --quiet tests
# Starts the stack, or leaves it running as it is; a new image or changed settings recreate the runner.
if ! out=$("${COMPOSE[@]}" up -d --wait db tests 2>&1); then
	echo "$out" >&2
	exit 1
fi

ENVS=(-e "BUILD_CHECK=$BUILD_CHECK")
[[ -n "${INTEGRATION_WORKERS:-}" ]] && ENVS+=(-e "INTEGRATION_WORKERS=$INTEGRATION_WORKERS")
TTY=()
[[ -t 0 && -t 1 ]] || TTY=(-T)
# Stopping this script (Ctrl+C) stops the run inside the runner too, not only the docker client.
halt() {
	"${COMPOSE[@]}" exec -T tests bash /repo/scripts/test-in-container.sh halt >/dev/null 2>&1 || true
	exit 130
}
trap halt INT TERM
"${COMPOSE[@]}" exec "${TTY[@]}" "${ENVS[@]}" tests bash /repo/scripts/test-in-container.sh "$@"
