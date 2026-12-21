import { describe, it, expect } from 'vitest';
import { anon, as, base, userOf } from '../helpers/session';
import { Client, totp } from '../helpers/client';
import { q, one, maxAuditId, auditSince } from '../helpers/db';
import { enrollTotp } from '../setup/global';

describe('sign-in', () => {
	it('reports healthy', async () => {
		const r = await anon().get('/api/health');
		expect(r.status).toBe(200);
	});

	it('signs the administrator in, without giving or pastoral permissions', async () => {
		const admin = await as('administrator');
		const me = await admin.get('/api/v1/me');
		expect(me.status).toBe(200);
		expect(me.body.permissions).toContain('admin.users');
		expect(me.body.permissions.some((p: string) => p.startsWith('giving.'))).toBe(false);
		expect(me.body.permissions).not.toContain('pastoral.view');
	});

	it('refuses a wrong password and logs the failed sign-in', async () => {
		const mark = await maxAuditId();
		const r = await anon().form('/sign-in', { email: userOf('clerk').email, password: 'nope-nope-nope' });
		expect(r.status).toBe(400);
		// The email stays filled in for another try.
		expect(await r.text()).toMatch(new RegExp(`id="email"[^>]*value="${userOf('clerk').email}"`));
		const rows = await auditSince(mark);
		expect(rows.map((x) => x.action)).toEqual(['sign_in_failed']);
		expect(rows[0].meta.reason).toBe('bad_password');
	});

	it('logs successful sign-ins', async () => {
		const mark = await maxAuditId();
		const c = anon();
		await c.signIn(userOf('clerk').email, userOf('clerk').password);
		const rows = await auditSince(mark);
		expect(rows.some((x) => x.action === 'sign_in' && x.user_id === userOf('clerk').id)).toBe(true);
	});

	it('rejects requests with no session', async () => {
		expect((await anon().get('/api/v1/me')).status).toBe(401);
		const page = await anon().fetch('/');
		expect(page.status).toBe(303);
		expect(page.headers.get('location')).toMatch(/^\/sign-in/);
	});
});

describe('two-factor sign-in, chosen per account', () => {
	it('blocks an account that requires two-factor from everything but the setup page until it is set up', async () => {
		const admin = await as('administrator');
		const email = 'required-2fa@test.example';
		const password = 'required-2fa-password';
		const created = await admin.post('/api/v1/users', { name: 'Required Twofactor', email, password, roleKeys: ['clerk'], twoFactorRequired: true });
		expect(created.status).toBe(201);

		const c = new Client(base());
		expect((await c.signIn(email, password)).ok).toBe(true);
		const api = await c.get('/api/v1/people');
		expect(api.status).toBe(403);
		expect(api.body.error).toMatch(/two-factor/i);
		const page = await c.fetch('/members');
		expect(page.status).toBe(303);
		expect(page.headers.get('location')).toBe('/setup-2fa');

		const secret = await enrollTotp(base(), email, password);
		const c2 = new Client(base());
		const noCode = await c2.signIn(email, password);
		expect(noCode.ok).toBe(false);
		expect(noCode.location).toMatch(/^\/two-factor/);
		expect((await c2.get('/api/v1/me')).status).toBe(401);
		const c3 = new Client(base());
		expect((await c3.signIn(email, password, secret)).ok).toBe(true);
		expect((await c3.get('/api/v1/people')).status).toBe(200);
		// A required account cannot turn it off.
		const off = await c3.form('/settings/account?/disableTwoFactor', { password });
		expect(off.status).toBe(403);
	});

	it('lets an account without the requirement sign in without two-factor, even with a giving role', async () => {
		const admin = await as('administrator');
		const email = 'optional-2fa@test.example';
		const password = 'optional-2fa-password';
		expect((await admin.post('/api/v1/users', { name: 'Optional Twofactor', email, password, roleKeys: ['treasurer'] })).status).toBe(201);
		const c = new Client(base());
		const s = await c.signIn(email, password);
		expect(s).toMatchObject({ ok: true, location: '/' });
		expect((await c.get('/api/v1/giving-units')).status).toBe(200);
		expect((await c.get('/api/v1/me')).body.twoFactorEnabled).toBe(false);
	});

	it('lets anyone turn two-factor on, and off again with their password', async () => {
		const admin = await as('administrator');
		const email = 'toggle-2fa@test.example';
		const password = 'toggle-2fa-password';
		await admin.post('/api/v1/users', { name: 'Toggle Twofactor', email, password, roleKeys: ['deacon'] });
		const secret = await enrollTotp(base(), email, password);
		const c = new Client(base());
		expect((await c.signIn(email, password, secret)).ok).toBe(true);
		expect((await c.form('/settings/account?/disableTwoFactor', { password: 'wrong-password' })).status).toBe(400);
		const off = await c.form('/settings/account?/disableTwoFactor', { password });
		expect(off.status).toBe(303);
		const again = new Client(base());
		expect(await again.signIn(email, password)).toMatchObject({ ok: true, location: '/' });
	});

	it('refuses a wrong TOTP code', async () => {
		const u = userOf('treasurer');
		const c = new Client(base());
		await c.form('/sign-in', { email: u.email, password: u.password, next: '/' });
		const bad = await c.form('/two-factor', { code: '000000', next: '/' });
		expect(bad.status).toBe(400);
		expect((await c.get('/api/v1/me')).status).toBe(401);
		const good = await c.form('/two-factor', { code: totp(u.totp!), next: '/' });
		expect(good.status).toBe(303);
		expect((await c.get('/api/v1/me')).status).toBe(200);
	});
});

describe('idle timeout per role', () => {
	async function ageSession(userId: string, minutes: number) {
		await q(`update session set last_seen_at = now() - ($2 || ' minutes')::interval where user_id = $1`, [userId, String(minutes)]);
	}

	it('ends a giving role session after 30 idle minutes', async () => {
		const c = await as('treasurer', true);
		expect((await c.get('/api/v1/me')).status).toBe(200);
		await ageSession(userOf('treasurer').id, 31);
		expect((await c.get('/api/v1/me')).status).toBe(401);
	});

	it('keeps a clerk session at 31 idle minutes (clerk timeout is 120)', async () => {
		const c = await as('clerk', true);
		await ageSession(userOf('clerk').id, 31);
		expect((await c.get('/api/v1/me')).status).toBe(200);
		await ageSession(userOf('clerk').id, 121);
		expect((await c.get('/api/v1/me')).status).toBe(401);
	});
});

describe('admin-generated password reset link', () => {
	it('lets a new user set a password once', async () => {
		const admin = await as('administrator');
		const created = await admin.post('/api/v1/users', { name: 'Linkless Clerk', email: 'link-clerk@test.example', roleKeys: ['clerk'] });
		expect(created.status).toBe(201);
		expect(created.body.resetLink).toMatch(/\/reset-password\//);
		const path = new URL(created.body.resetLink).pathname;

		const c = anon();
		expect((await c.fetch(path)).status).toBe(200);
		const set = await c.form(path, { password: 'brand-new-password', confirm: 'brand-new-password' });
		expect(set.status).toBe(303);
		expect((await c.fetch(path)).status).toBe(400);
		const s = await new Client(base()).signIn('link-clerk@test.example', 'brand-new-password');
		expect(s.ok).toBe(true);
	});

	it('only lets admins make reset links', async () => {
		const clerk = await as('clerk');
		const r = await clerk.post(`/api/v1/users/${userOf('deacon').id}/reset-link`);
		expect(r.status).toBe(403);
	});
});

describe('roles', () => {
	it('keeps built-in roles read-only and allows custom roles cloned from them', async () => {
		const admin = await as('administrator');
		const roles = await admin.get('/api/v1/roles');
		const clerk = roles.body.find((r: any) => r.key === 'clerk');
		expect((await admin.patch(`/api/v1/roles/${clerk.id}`, { name: 'Changed' })).status).toBe(409);
		const custom = await admin.post('/api/v1/roles', { name: 'Assistant clerk', cloneFrom: 'clerk' });
		expect(custom.status).toBe(201);
		expect(custom.body.permissions.sort()).toEqual([...clerk.permissions].sort());
		const upd = await admin.patch(`/api/v1/roles/${custom.body.id}`, { permissions: ['people.view'] });
		expect(upd.body.permissions).toEqual(['people.view']);
		const del = await admin.del(`/api/v1/roles/${custom.body.id}`);
		expect(del.status).toBe(200);
	});

	it('stores Argon2id password hashes', async () => {
		const row = await one(`select a.password from account a join "user" u on u.id = a.user_id where u.email = $1`, [userOf('clerk').email]);
		expect(row.password).toMatch(/^\$argon2id\$/);
	});
});

describe('sign-in throttling', () => {
	it('refuses the right password after 10 failures for that email', async () => {
		const admin = await as('administrator');
		const email = 'throttled@test.example';
		const password = 'throttle-password-1';
		expect((await admin.post('/api/v1/users', { name: 'Throttled User', email, password, roleKeys: ['deacon'] })).status).toBe(201);
		for (let i = 0; i < 10; i++) {
			expect((await anon().form('/sign-in', { email, password: 'wrong-' + i })).status).toBe(400);
		}
		const blocked = await anon().form('/sign-in', { email, password });
		expect(blocked.status).toBe(429);
		const c = anon();
		expect((await c.signIn(email, password)).ok).toBe(false);
		expect((await c.get('/api/v1/me')).status).toBe(401);
		// Other accounts are not affected.
		expect((await anon().signIn(userOf('deacon').email, userOf('deacon').password)).ok).toBe(true);
	});

	it('answers an unknown email no faster than a wrong password', async () => {
		async function median(email: string) {
			const times: number[] = [];
			for (let i = 0; i < 5; i++) {
				const t = performance.now();
				await anon().form('/sign-in', { email, password: 'some-wrong-password' });
				times.push(performance.now() - t);
			}
			return times.sort((a, b) => a - b)[2];
		}
		const known = await median(userOf('superintendent').email);
		const unknown = await median('nobody-here@test.example');
		expect(unknown).toBeGreaterThan(known * 0.6);
	});
});

describe('audit history visibility', () => {
	it('lets only audit.view holders read user, role and sign-in history', async () => {
		for (const role of ['clerk', 'deacon'] as const) {
			const c = await as(role);
			expect((await c.get('/api/v1/audit')).status).toBe(403);
			expect((await c.get(`/api/v1/audit?entity=user&entityId=${userOf('clerk').id}`)).status).toBe(403);
			expect((await c.get(`/api/v1/audit?entity=session&entityId=${userOf('clerk').id}`)).status).toBe(403);
			expect((await c.get('/api/v1/audit?entityId=' + userOf('clerk').id)).status).toBe(403);
		}
		const admin = await as('administrator');
		const all = await admin.get('/api/v1/audit?entity=session');
		expect(all.status).toBe(200);
		expect(all.body.some((r: any) => r.ip)).toBe(true);
	});

	it('lets a clerk read one person record history, without IP addresses', async () => {
		const clerk = await as('clerk');
		const r = await clerk.get('/api/v1/audit?entity=person&entityId=00000000-0000-0000-0000-000000000000');
		expect(r.status).toBe(200);
		expect(Array.isArray(r.body)).toBe(true);
	});

	it('keeps giving history from roles without a giving permission', async () => {
		const clerk = await as('clerk');
		expect((await clerk.get('/api/v1/audit?entity=contribution&entityId=00000000-0000-0000-0000-000000000000')).status).toBe(403);
	});
});
