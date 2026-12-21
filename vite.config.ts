import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({ out: 'build' }),
			// SvelteKit's own same-origin check on form posts is off ('*' is how SvelteKit 3 turns it off): it
			// refused the OAuth token and revoke requests, which come server to server with no Origin. The
			// same check runs in src/hooks.server.ts instead (crossSiteForm), with those endpoints exempt, and
			// unlike SvelteKit's it also runs on the dev and test servers.
			csrf: { trustedOrigins: ['*'] },
			// Content security policy for every page: only this site's own scripts (the theme script in
			// app.html carries the per-request nonce), styles, fonts and images; no framing; no plugins.
			csp: {
				mode: 'nonce',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'media-src': ['self', 'blob:'],
					'frame-src': ['self'],
					'frame-ancestors': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'object-src': ['none']
				}
			}
		})
	],
	// #lib is a subpath import (package.json "imports"; tsconfig "paths" for the type checker). Vite's own
	// resolver is told too, so client, server and test builds all find it the same way.
	resolve: { alias: [{ find: /^#lib(?=\/|$)/, replacement: fileURLToPath(new URL('./src/lib', import.meta.url)) }] },
	// The integration test servers (MS_TEST_SERVER) neither watch files nor push reloads.
	server: { fs: { allow: ['fonts', 'templates', 'brand'] }, ...(process.env.MS_TEST_SERVER ? { hmr: false, watch: null } : {}) },
	// The test runner starts two dev servers at once (integration and end to end); each keeps its own cache.
	cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
	test: {
		projects: [
			{
				extends: true,
				test: {
					name: 'unit',
					include: ['tests/unit/**/*.test.ts'],
					environment: 'node'
				}
			},
			{
				extends: true,
				test: {
					name: 'integration',
					include: ['tests/integration/**/*.test.ts'],
					environment: 'node',
					globalSetup: ['tests/setup/global.ts'],
					setupFiles: ['tests/setup/worker.ts'],
					// One worker per test database and server (tests/setup/global.ts).
					fileParallelism: true,
					maxWorkers: Math.max(1, Math.min(8, Number(process.env.INTEGRATION_WORKERS ?? 4) || 4)),
					testTimeout: 60_000,
					hookTimeout: 120_000
				}
			}
		]
	}
});
