/** Deployment part 1: headers, /healthz, the faked-IP check against the running app, and the two-factor default. */
import { describe, it, expect } from 'vitest';
import { anon, as } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { makePerson } from '../helpers/fixtures';

describe('running on the open internet', () => {
	it('answers /healthz without sign-in and without church or person data', async () => {
		const r = await anon().fetch('/healthz');
		expect(r.status).toBe(200);
		const body = await r.json();
		expect(Object.keys(body).sort()).toEqual(['db', 'lastBackupAgeHours', 'ok', 'version']);
		expect(body).toMatchObject({ ok: true, db: true });
		expect(typeof body.version).toBe('string');
	});

	it('sends a content security policy, nosniff, same-origin referrer and a camera only where photos are taken', async () => {
		const r = await anon().fetch('/sign-in');
		const csp = r.headers.get('content-security-policy') ?? '';
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).toMatch(/script-src 'self' 'nonce-/);
		expect(r.headers.get('x-content-type-options')).toBe('nosniff');
		expect(r.headers.get('referrer-policy')).toBe('same-origin');
		expect(r.headers.get('permissions-policy')).toContain('camera=()');
		const html = await r.text();
		expect(html).toMatch(/<script nonce="[^"%]+">\(function\(\)\{var d=document/);
		const clerk = await as('clerk');
		const p = await makePerson();
		expect((await clerk.fetch(`/members/${p.id}`)).headers.get('permissions-policy')).toContain('camera=(self)');
		// The test server runs on http, so no HSTS.
		expect(r.headers.get('strict-transport-security')).toBeNull();
	});

	it('does not believe a client that sends proxy headers directly', async () => {
		const mark = await maxAuditId();
		await anon().fetch('/sign-in', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '198.51.100.77', 'x-forwarded-for': '198.51.100.78' }, body: 'email=nobody%40example.org&password=wrong-password-1' });
		const rows = await auditSince(mark);
		expect(rows.length).toBeGreaterThan(0);
		for (const r of rows) expect([r.ip]).not.toContain('198.51.100.77');
		for (const r of rows) expect([r.ip]).not.toContain('198.51.100.78');
	});

	it('starts new installs on giving roles, keeps a saved policy, and puts an install from before the setting on per-account', async () => {
		const { ensureSettings, initialTwoFactorPolicy } = await import('../../src/lib/server/services/settings');
		expect(initialTwoFactorPolicy(0)).toBe('giving_roles');
		expect(initialTwoFactorPolicy(12)).toBe('per_account');
		const [saved] = await q(`select value from setting where key = 'security'`);
		await ensureSettings();
		expect((await q(`select value from setting where key = 'security'`))[0].value).toEqual(saved.value);
		await q(`delete from setting where key = 'security'`);
		await ensureSettings();
		expect((await q(`select value from setting where key = 'security'`))[0].value).toEqual({ twoFactorPolicy: 'per_account' });
		await q(`update setting set value = $1 where key = 'security'`, [saved.value]);
		await (await import('../../src/lib/server/db')).closeDb();
	});
});
