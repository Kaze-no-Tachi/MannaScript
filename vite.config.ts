import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({ out: 'build' }),
			// Same-origin checks on form posts. The REST API is cookie-authenticated too,
			// so cross-site POSTs are refused for both.
			csrf: { trustedOrigins: [] },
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
	server: { fs: { allow: ['fonts', 'templates', 'brand'] } },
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
					fileParallelism: false,
					testTimeout: 60_000,
					hookTimeout: 120_000
				}
			}
		]
	}
});
