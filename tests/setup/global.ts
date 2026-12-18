/**
 * Integration test setup: a clean database, a real SvelteKit dev server, and one user per built-in role
 * (giving roles enrolled in TOTP through the real setup pages).
 */
import type { TestProject } from 'vitest/node';
import { rm } from 'node:fs/promises';
import pg from 'pg';
import { Client, totp } from '../helpers/client';
import { migrateAndGrant } from '../../scripts/migrate.mjs';
import { MOCK_GOOGLE, startMockGoogle } from './mockGoogle';

declare module 'vitest' {
	export interface ProvidedContext {
		baseUrl: string;
		users: Record<string, { id: string; email: string; password: string; totp?: string }>;
	}
}

const PORT = 5199;
const BASE = `http://127.0.0.1:${PORT}`;
const ROLES = ['pastor', 'clerk', 'treasurer', 'counter', 'superintendent', 'teacher', 'deacon', 'visitation'];
const GIVING_ROLES = new Set(['pastor', 'treasurer', 'counter']);

export async function resetDatabase(url: string) {
	const c = new pg.Client({ connectionString: url });
	await c.connect();
	await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; drop schema if exists pgboss cascade; create schema public;');
	await c.end();
}

export default async function setup(project: TestProject) {
	Object.assign(process.env, {
		BASE_URL: BASE,
		ORIGIN: BASE,
		ADMIN_EMAIL: 'admin@test.example',
		ADMIN_PASSWORD: 'admin-password-1',
		ADMIN_NAME: 'Test Admin',
		CHURCH_NAME: 'Test Baptist Church',
		JOBS_ENABLED: 'false',
		RATE_LIMIT: 'false',
		SEED_DEMO: 'false',
		MAIL_CAPTURE_DIR: '/tmp/ms-mail',
		// Google sign-in against a local stand-in (tests/setup/mockGoogle.ts).
		GOOGLE_CLIENT_ID: 'test-client-id',
		GOOGLE_CLIENT_SECRET: 'test-client-secret',
		GOOGLE_AUTH_URL: `${MOCK_GOOGLE}/authorize`,
		GOOGLE_TOKEN_URL: `${MOCK_GOOGLE}/token`,
		GOOGLE_USERINFO_URL: `${MOCK_GOOGLE}/userinfo`
	});
	const google = await startMockGoogle();
	// Reset and migrate as the owner; the server itself only ever gets the limited app role.
	const ownerUrl = process.env.TEST_DATABASE_OWNER_URL!;
	delete process.env.DATABASE_OWNER_URL;
	await resetDatabase(ownerUrl);
	await migrateAndGrant({ ownerUrl, appUser: process.env.APP_DB_USER, appPassword: process.env.APP_DB_PASSWORD, migrationsDir: 'drizzle' });
	await rm(process.env.DATA_DIR ?? '/tmp/ms-data', { recursive: true, force: true });
	await rm(process.env.BACKUP_DIR ?? '/tmp/ms-backups', { recursive: true, force: true });
	await rm('/tmp/ms-mail', { recursive: true, force: true });

	const { createServer } = await import('vite');
	const server = await createServer({
		server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false, watch: null },
		logLevel: 'warn'
	});
	await server.listen();
	const health = await fetch(BASE + '/api/health');
	if (!health.ok) throw new Error('server did not become healthy');

	const admin = new Client(BASE);
	const s = await admin.signIn('admin@test.example', 'admin-password-1');
	if (!s.ok) throw new Error('admin sign-in failed: ' + JSON.stringify(s));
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
		if (GIVING_ROLES.has(role)) users[role].totp = await enrollTotp(email, password);
	}
	project.provide('baseUrl', BASE);
	project.provide('users', users);

	return async () => {
		const dbmod = await server.ssrLoadModule('/src/lib/server/db/index.ts');
		await dbmod.closeDb();
		await server.close();
		google.close();
	};
}

/** Walks the forced two-factor setup the way a person would and returns the TOTP secret. */
export async function enrollTotp(email: string, password: string) {
	const c = new Client(BASE);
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
