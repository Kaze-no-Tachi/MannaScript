/**
 * Integration test setup: one database and one real SvelteKit dev server per test worker, so test files
 * run in parallel (INTEGRATION_WORKERS, 4 by default), and one user per built-in role (giving roles
 * enrolled in TOTP through the real setup pages).
 *
 * The first database is migrated and its users made through a first server; it is then copied with
 * CREATE DATABASE ... TEMPLATE for the other workers, so every worker has the same users and secrets.
 * Each worker gets its own server (a `vite dev` child process), database, data, backup and mail folders,
 * and Google stand-in; tests/setup/worker.ts points each test file at its worker's.
 */
import type { TestProject } from 'vitest/node';
import { spawn, type ChildProcess } from 'node:child_process';
import { rm } from 'node:fs/promises';
import pg from 'pg';
import { Client, totp } from '../helpers/client';
import { migrateAndGrant } from '../../scripts/migrate.mjs';
import { startMockGoogle } from './mockGoogle';

export interface TestServer {
	baseUrl: string;
	dbUrl: string;
	ownerUrl: string;
	google: string;
	dataDir: string;
	backupDir: string;
	mailDir: string;
}

declare module 'vitest' {
	export interface ProvidedContext {
		baseUrl: string;
		servers: TestServer[];
		users: Record<string, { id: string; email: string; password: string; totp?: string }>;
	}
}

const ROLES = ['pastor', 'clerk', 'treasurer', 'counter', 'superintendent', 'teacher', 'deacon', 'visitation', 'usher'];
const GIVING_ROLES = new Set(['pastor', 'treasurer', 'counter']);
export const WORKERS = Math.max(1, Math.min(8, Number(process.env.INTEGRATION_WORKERS ?? 4) || 4));

export async function resetDatabase(url: string) {
	const c = new pg.Client({ connectionString: url });
	await c.connect();
	await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; drop schema if exists pgboss cascade; create schema public;');
	await c.end();
}

const withDb = (url: string, name: string) => url.replace(/\/[^/]+$/, `/${name}`);
const dbName = (url: string) => url.replace(/^.*\//, '');

/** Worker i (0-based): the first uses the test database as it is; the others get copies. */
function workerConfig(i: number): TestServer {
	const base = process.env.DATABASE_URL!;
	const owner = process.env.TEST_DATABASE_OWNER_URL!;
	const name = i === 0 ? dbName(base) : `${dbName(base)}_w${i + 1}`;
	return {
		baseUrl: `http://127.0.0.1:${5199 + i * 2}`,
		dbUrl: withDb(base, name),
		ownerUrl: withDb(owner, name),
		google: `http://127.0.0.1:${5198 + i * 2}`,
		dataDir: `/tmp/ms-w${i + 1}-data`,
		backupDir: `/tmp/ms-w${i + 1}-backups`,
		mailDir: `/tmp/ms-w${i + 1}-mail`
	};
}

/** Starts `vite dev` for one worker with its own settings, and waits until it answers. */
async function startServer(s: TestServer): Promise<ChildProcess> {
	const port = new URL(s.baseUrl).port;
	const child = spawn('pnpm', ['exec', 'vite', 'dev', '--port', port, '--host', '127.0.0.1', '--strictPort', '--logLevel', 'warn'], {
		stdio: ['ignore', 'inherit', 'inherit'],
		env: {
			...process.env,
			MS_TEST_SERVER: '1',
			VITE_CACHE_DIR: `node_modules/.vite-int-${port}`,
			DATABASE_URL: s.dbUrl,
			BASE_URL: s.baseUrl,
			ORIGIN: s.baseUrl,
			DATA_DIR: s.dataDir,
			BACKUP_DIR: s.backupDir,
			MAIL_CAPTURE_DIR: s.mailDir,
			GOOGLE_AUTH_URL: `${s.google}/authorize`,
			GOOGLE_TOKEN_URL: `${s.google}/token`,
			GOOGLE_USERINFO_URL: `${s.google}/userinfo`
		}
	});
	const deadline = Date.now() + 180_000;
	for (;;) {
		if (child.exitCode !== null) throw new Error(`test server on ${s.baseUrl} exited (${child.exitCode})`);
		try {
			if ((await fetch(s.baseUrl + '/api/health')).ok) return child;
		} catch {
			/* not listening yet */
		}
		if (Date.now() > deadline) throw new Error(`test server on ${s.baseUrl} did not become healthy`);
		await new Promise((r) => setTimeout(r, 250));
	}
}

async function stopServer(child: ChildProcess) {
	if (child.exitCode !== null) return;
	const done = new Promise((r) => child.once('exit', r));
	child.kill('SIGTERM');
	await Promise.race([done, new Promise((r) => setTimeout(r, 10_000))]);
	if (child.exitCode === null) child.kill('SIGKILL');
}

export default async function setup(project: TestProject) {
	Object.assign(process.env, {
		ADMIN_EMAIL: 'admin@test.example',
		ADMIN_PASSWORD: 'admin-password-1',
		ADMIN_NAME: 'Test Admin',
		CHURCH_NAME: 'Test Baptist Church',
		JOBS_ENABLED: 'false',
		RATE_LIMIT: 'false',
		SEED_DEMO: 'false',
		GOOGLE_CLIENT_ID: 'test-client-id',
		GOOGLE_CLIENT_SECRET: 'test-client-secret'
	});
	const servers = Array.from({ length: WORKERS }, (_, i) => workerConfig(i));
	const googles = await Promise.all(servers.map((s) => startMockGoogle(Number(new URL(s.google).port))));
	for (const s of servers) for (const dir of [s.dataDir, s.backupDir, s.mailDir]) await rm(dir, { recursive: true, force: true });

	// Reset and migrate the first database as the owner; servers only ever get the limited app role.
	const first = servers[0];
	delete process.env.DATABASE_OWNER_URL;
	await resetDatabase(first.ownerUrl);
	await migrateAndGrant({ ownerUrl: first.ownerUrl, appUser: process.env.APP_DB_USER, appPassword: process.env.APP_DB_PASSWORD, migrationsDir: 'drizzle' });

	// Users, through a server on the first database.
	const child = await startServer(first);
	const admin = new Client(first.baseUrl);
	const signedIn = await admin.signIn('admin@test.example', 'admin-password-1');
	if (!signedIn.ok) throw new Error('admin sign-in failed: ' + JSON.stringify(signedIn));
	const me = await admin.get('/api/v1/me');
	const users: Record<string, { id: string; email: string; password: string; totp?: string }> = {
		administrator: { id: me.body.id, email: 'admin@test.example', password: 'admin-password-1' }
	};
	for (const role of ROLES) {
		const email = `${role}@test.example`;
		const password = `${role}-password-1`;
		const r = await admin.post('/api/v1/users', { name: `Test ${role[0].toUpperCase()}${role.slice(1)}`, email, password, roleKeys: [role] });
		if (r.status !== 201) throw new Error(`create ${role}: ${JSON.stringify(r.body)}`);
		users[role] = { id: r.body.user.id, email, password };
		if (GIVING_ROLES.has(role)) users[role].totp = await enrollTotp(first.baseUrl, email, password);
	}

	// Every worker starts with two-factor chosen per account (a new install requires it for giving roles);
	// tests that change the policy put it back.
	const pol = await admin.patch('/api/v1/settings/security', { twoFactorPolicy: 'per_account' });
	if (pol.status !== 200) throw new Error('could not set the two-factor policy: ' + JSON.stringify(pol.body));

	// Copy the first database for the other workers (a template must have no one connected).
	const children: ChildProcess[] = [];
	if (servers.length > 1) {
		await stopServer(child);
		const adminDb = new pg.Client({ connectionString: process.env.TEST_DATABASE_ADMIN_URL });
		await adminDb.connect();
		try {
			await adminDb.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [dbName(first.dbUrl)]);
			for (const s of servers.slice(1)) {
				const name = dbName(s.dbUrl);
				await adminDb.query(`drop database if exists "${name}" with (force)`);
				await adminDb.query(`create database "${name}" template "${dbName(first.dbUrl)}" owner "${new URL(first.ownerUrl).username}"`);
			}
		} finally {
			await adminDb.end();
		}
		// Database-level grants are not copied with the template.
		for (const s of servers.slice(1)) await migrateAndGrant({ ownerUrl: s.ownerUrl, appUser: process.env.APP_DB_USER, appPassword: process.env.APP_DB_PASSWORD, migrationsDir: 'drizzle' });
		children.push(...(await Promise.all(servers.map(startServer))));
	} else children.push(child);

	project.provide('baseUrl', first.baseUrl);
	project.provide('servers', servers);
	project.provide('users', users);

	return async () => {
		await Promise.all(children.map(stopServer));
		for (const g of googles) g.close();
	};
}

/** Walks the forced two-factor setup the way a person would and returns the TOTP secret. */
export async function enrollTotp(base: string, email: string, password: string) {
	const c = new Client(base);
	const r = await c.signIn(email, password);
	if (!r.ok || r.location !== '/') throw new Error('first sign-in failed for ' + email);
	const start = await c.form('/setup-2fa?/start', { password });
	const html = await start.text();
	const secret = /by hand:[\s\S]*?<code[^>]*>([A-Z2-7=]+)<\/code>/.exec(html)?.[1];
	if (!secret) throw new Error('no TOTP secret in setup page for ' + email + ': ' + start.status + ' ' + (html.match(/<main[\s\S]*<\/main>/)?.[0] ?? html).replace(/<style[\s\S]*?<\/style>/g, '').slice(0, 1500));
	const verify = await c.form('/setup-2fa?/verify', { code: totp(secret), qr: '', secret, backupCodes: '' });
	if (verify.status !== 303) throw new Error('TOTP verify failed for ' + email + ': ' + verify.status);
	return secret;
}
