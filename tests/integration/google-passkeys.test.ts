/** Deployment part 2: Google sign-in (no sign-up, two-factor still applies) and passkey administration. */
import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Client, totp } from '../helpers/client';
import { as, base, userOf } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { mockGoogle } from '../setup/mockGoogle';

async function googleAs(email: string, opts: { verified?: boolean; sub?: string; client?: Client; next?: string } = {}) {
	await fetch(`${mockGoogle()}/next`, { method: 'POST', body: JSON.stringify({ email, verified: opts.verified ?? true, sub: opts.sub }) });
	const c = opts.client ?? new Client(base());
	const start = await c.fetch(`/auth/google${opts.next ? `?next=${encodeURIComponent(opts.next)}` : ''}`);
	expect(start.status).toBe(303);
	const toGoogle = start.headers.get('location')!;
	expect(toGoogle.startsWith(`${mockGoogle()}/authorize?`)).toBe(true);
	expect(new URL(toGoogle).searchParams.get('code_challenge_method')).toBe('S256');
	const back = await fetch(toGoogle, { redirect: 'manual' });
	const cb = new URL(back.headers.get('location')!);
	const done = await c.fetch(cb.pathname + cb.search);
	return { c, status: done.status, location: done.headers.get('location') };
}

afterAll(async () => {
	await (await as('administrator')).patch('/api/v1/settings/security', { twoFactorPolicy: 'per_account' });
});

describe('Google sign-in', () => {
	it('shows the button only because Google is configured', async () => {
		expect(await (await new Client(base()).fetch('/sign-in')).text()).toContain('Sign in with Google');
	});

	it('refuses a Google account with no MannaScript user, with an audit row holding the email only', async () => {
		const mark = await maxAuditId();
		const r = await googleAs('stranger@example.org');
		expect(r.location).toBe('/sign-in?google=unknown');
		expect((await r.c.get('/api/v1/me')).status).toBe(401);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'sign_in_failed', entity_id: null, user_id: '' });
		// Sign-ins also record the device and network (for new-device notices).
		expect(rows[0].meta).toEqual({ email: 'stranger@example.org', method: 'google', reason: 'google_not_set_up', device: expect.any(String), ipRange: expect.any(String) });
		const page = await (await r.c.fetch('/sign-in?google=unknown')).text();
		expect(page).toContain('set up for MannaScript. Ask your church office.');
	});

	it('refuses an unverified Google email even when it matches', async () => {
		const r = await googleAs(userOf('clerk').email, { verified: false });
		expect(r.location).toBe('/sign-in?google=unknown');
	});

	it('signs a known user in, records the method, and connects Google to the account', async () => {
		const mark = await maxAuditId();
		const r = await googleAs(userOf('clerk').email, { next: '/members' });
		expect(r.location).toBe('/members');
		expect((await r.c.get('/api/v1/me')).status).toBe(200);
		const rows = (await auditSince(mark)).filter((x) => x.action === 'sign_in');
		expect(rows[0].meta).toMatchObject({ method: 'google', twoFactor: false });
		const [s] = await q(`select method, second_factor_pending from session where user_id = $1 order by created_at desc limit 1`, [userOf('clerk').id]);
		expect(s).toEqual({ method: 'google', second_factor_pending: false });
		const [acct] = await q(`select account_id from account where user_id = $1 and provider_id = 'google'`, [userOf('clerk').id]);
		expect(acct.account_id).toBe(`sub-${userOf('clerk').email}`);
		// Someone else's Google account with the same email (a different Google id) is refused.
		expect((await googleAs(userOf('clerk').email, { sub: 'someone-else' })).location).toBe('/sign-in?google=unknown');
	});

	it('still asks for the authenticator code under the giving-roles policy', async () => {
		const admin = await as('administrator');
		expect((await admin.patch('/api/v1/settings/security', { twoFactorPolicy: 'giving_roles' })).status).toBe(200);
		const u = userOf('treasurer');
		const r = await googleAs(u.email, { next: '/giving' });
		expect(r.location).toBe(`/two-factor?next=${encodeURIComponent('/giving')}`);
		// Nothing is open until the code is in.
		expect((await r.c.get('/api/v1/me')).status).toBe(401);
		expect((await r.c.fetch('/members')).headers.get('location')).toBe('/two-factor');
		const bad = await r.c.form('/two-factor', { code: '000000', next: '/giving' });
		expect(bad.status).toBe(400);
		const ok = await r.c.form('/two-factor', { code: totp(u.totp!), next: '/giving' });
		expect(ok.status).toBe(303);
		expect(ok.headers.get('location')).toBe('/giving');
		expect((await r.c.get('/api/v1/me')).status).toBe(200);
		const [last] = await q(`select meta from audit_log where action = 'sign_in' and user_id = $1 order by id desc limit 1`, [u.id]);
		expect(last.meta).toMatchObject({ method: 'google', twoFactor: true });
	});

	it('asks for the authenticator code from anyone who turned two-factor on, even when the policy does not require it', async () => {
		const admin = await as('administrator');
		expect((await admin.patch('/api/v1/settings/security', { twoFactorPolicy: 'per_account' })).status).toBe(200);
		const u = userOf('treasurer');
		expect(u.totp).toBeTruthy();
		const [flag] = await q(`select two_factor_required, two_factor_enabled from "user" where id = $1`, [u.id]);
		expect(flag).toEqual({ two_factor_required: false, two_factor_enabled: true });
		const r = await googleAs(u.email, { next: '/members' });
		expect(r.location).toBe(`/two-factor?next=${encodeURIComponent('/members')}`);
		expect((await r.c.get('/api/v1/me')).status).toBe(401);
		const [s] = await q(`select second_factor_pending from session where user_id = $1 order by created_at desc limit 1`, [u.id]);
		expect(s.second_factor_pending).toBe(true);
		const ok = await r.c.form('/two-factor', { code: totp(u.totp!), next: '/members' });
		expect(ok.status).toBe(303);
		expect(ok.headers.get('location')).toBe('/members');
		expect((await r.c.get('/api/v1/me')).status).toBe(200);
	});

	it('lets an administrator disconnect a user’s Google, with an audit row, and then refuses Google for them', async () => {
		const admin = await as('administrator');
		const mark = await maxAuditId();
		const r = await admin.del(`/api/v1/users/${userOf('clerk').id}/google`);
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'update', entity: 'user', entity_id: userOf('clerk').id });
		expect(rows[0].meta).toMatchObject({ google: 'disconnect', byAdmin: true });
		expect((await googleAs(userOf('clerk').email)).location).toBe('/sign-in?google=unknown');
		expect((await (await as('clerk')).del(`/api/v1/users/${userOf('pastor').id}/google`)).status).toBe(403);
	});
});

describe('passkeys', () => {
	it('lets an administrator remove a user’s passkeys, with an audit row each', async () => {
		const u = userOf('deacon');
		await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Old phone', $2, 'AAAA'), ($1, 'Tablet', $3, 'AAAA')`, [u.id, randomUUID(), randomUUID()]);
		const admin = await as('administrator');
		const listed = (await admin.get(`/api/v1/users/${u.id}/passkeys`)).body;
		expect(listed.map((p: any) => p.name).sort()).toEqual(['Old phone', 'Tablet']);
		expect(JSON.stringify(listed)).not.toMatch(/public|credential/i);
		const mark = await maxAuditId();
		const r = await admin.del(`/api/v1/users/${u.id}/passkeys`);
		expect(r.body).toEqual({ removed: 2 });
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(2);
		expect(rows.every((x) => x.action === 'delete' && x.entity === 'passkey' && x.meta.byAdmin === true)).toBe(true);
		expect((await (await as('deacon')).del(`/api/v1/users/${userOf('clerk').id}/passkeys`)).status).toBe(403);
	});

	it('will not remove the last way a person can sign in', async () => {
		const u = userOf('superintendent');
		await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Only key', $2, 'AAAA')`, [u.id, randomUUID()]);
		const saved = await q(`select id, password from account where user_id = $1 and provider_id = 'credential'`, [u.id]);
		await q(`update account set password = null where user_id = $1 and provider_id = 'credential'`, [u.id]);
		try {
			const r = await (await as('administrator')).del(`/api/v1/users/${u.id}/passkeys`);
			expect(r.status).toBe(409);
			expect(r.body.error).toMatch(/last way/);
		} finally {
			await q(`update account set password = $2 where id = $1`, [saved[0].id, saved[0].password]);
			await q(`delete from passkey where user_id = $1`, [u.id]);
		}
	});

	it('asks for user verification on every passkey ceremony', async () => {
		const c = await as('clerk');
		const reg = (await c.post('/api/v1/me/passkeys/options')).body;
		expect(reg.authenticatorSelection).toMatchObject({ userVerification: 'required', residentKey: 'required' });
		expect(reg.rp.name).toBe('Test Baptist Church');
		const auth = (await new Client(base()).post('/auth/passkey/options')).body;
		expect(auth.userVerification).toBe('required');
		// A made-up answer is refused and logged.
		const anon = new Client(base());
		await anon.post('/auth/passkey/options');
		const r = await anon.post('/auth/passkey', { response: { id: 'nope', rawId: 'nope', type: 'public-key', response: {} } });
		expect(r.status).toBe(400);
	});
});
