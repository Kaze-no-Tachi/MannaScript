#!/usr/bin/env node
/**
 * `pnpm build`, failing when the build log has any warning (Svelte compiler warnings, Vite "(!)" notes,
 * SvelteKit deprecations). Run by scripts/test.sh check and all, so new warnings fail the test run.
 */
import { spawn } from 'node:child_process';

const WARNING = /\bwarn(ing)?s?\b|\(!\)|deprecat/i;
const child = spawn('pnpm', ['exec', 'vite', 'build'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0' } });
let log = '';
child.stdout.on('data', (d) => {
	log += d;
	process.stdout.write(d);
});
child.stderr.on('data', (d) => {
	log += d;
	process.stderr.write(d);
});
child.on('close', (code) => {
	if (code !== 0) process.exit(code ?? 1);
	const hits = log.split('\n').filter((l) => WARNING.test(l));
	if (hits.length) {
		console.error(`\nbuild-check: the build log has ${hits.length} warning line(s):\n${hits.map((l) => '  ' + l.trim()).join('\n')}`);
		process.exit(1);
	}
	console.log('\nbuild-check: no warnings in the build log.');
});
