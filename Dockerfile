# syntax=docker/dockerfile:1.7
# MannaScript: one image serves the web app, the REST API and the background jobs.

ARG NODE_VERSION=24
ARG TYPST_VERSION=0.15.1
ARG PNPM_VERSION=10.34.5

# ---------------------------------------------------------------------------
# base: Node, pnpm, Postgres 17 client tools (backups) and Typst (PDFs)
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG TYPST_VERSION
ARG PNPM_VERSION
ARG TARGETARCH
RUN set -eux; \
	apt-get update; \
	apt-get install -y --no-install-recommends ca-certificates curl gnupg xz-utils tar; \
	install -d /usr/share/postgresql-common/pgdg; \
	curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc; \
	echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list; \
	apt-get update; \
	apt-get install -y --no-install-recommends postgresql-client-17; \
	case "${TARGETARCH:-amd64}" in arm64) T=aarch64 ;; *) T=x86_64 ;; esac; \
	curl -fsSL "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-${T}-unknown-linux-musl.tar.xz" | tar -xJ -C /tmp; \
	mv /tmp/typst-*/typst /usr/local/bin/typst; \
	rm -rf /tmp/typst-*; \
	apt-get purge -y gnupg; \
	apt-get autoremove -y; \
	rm -rf /var/lib/apt/lists/*; \
	npm install -g pnpm@${PNPM_VERSION}; \
	typst --version; pg_dump --version
WORKDIR /app

# ---------------------------------------------------------------------------
# build: compile the SvelteKit app
# ---------------------------------------------------------------------------
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm exec svelte-kit sync && pnpm build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ---------------------------------------------------------------------------
# test: the build environment plus Chromium, used by scripts/test.sh
# ---------------------------------------------------------------------------
FROM base AS test
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright@1.66.1 install --with-deps chromium && rm -rf /var/lib/apt/lists/* /root/.npm
# rsync keeps the runner's own copy of the source (/app) in step with the repository (/repo); procps stops a run.
RUN apt-get update && apt-get install -y --no-install-recommends rsync procps && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------------------
# runtime
# ---------------------------------------------------------------------------
FROM base AS runtime
ENV NODE_ENV=production \
	PORT=3000 \
	HOST=0.0.0.0 \
	DATA_DIR=/data \
	BACKUP_DIR=/backups \
	BODY_SIZE_LIMIT=60M
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
COPY drizzle ./drizzle
COPY fonts ./fonts
COPY templates ./templates
COPY import-presets ./import-presets
COPY scripts/migrate.mjs scripts/restore-offsite.mjs scripts/files-migrate.mjs ./scripts/
RUN mkdir -p /data/photos /data/files /backups && chown -R node:node /data /backups
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
	CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "build"]
