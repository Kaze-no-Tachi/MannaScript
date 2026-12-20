/**
 * Removing users: Disable and Enable, and Delete. A never-used account is removed outright; anyone who
 * worked on records is soft deleted with every way to sign in wiped and their name kept on that history.
 */
import { describe, it, expect } from 'vitest';
import { Client } from '../helpers/client';
import { as, base, ROLES, userOf } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { fake, makePerson } from '../helpers/fixtures';
import { builtinPermissions } from '../../src/lib/permissions';
import { MOCK_GOOGLE } from '../setup/mockGoogle';

const PASSWORD = 'delete-user-password-1';

async function newUser(roleKeys: string[] = ['deacon']) {
	const email = `${fake('del').toLowerCase()}@example.org`;
	const r = await (await as('administrator')).post('/api/v1/users', { name: `Jane ${fake('Example')}`, email, password: PASSWORD, roleKeys });
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return { id: r.body.user.id as string, name: r.body.user.name as string, email };
}
async function signIn(email: string) {
	return (await new Client(base()).signIn(email, PASSWORD)).ok;
}
async function googleSignIn(email: string) {
	await fetch(`${MOCK_GOOGLE}/next`, { method: 'POST', body: JSON.stringify({ email, verified: true }) });
	const c = new Client(base());
	const start = await c.fetch('/auth/google');
	const back = await fetch(start.headers.get('location')!, { redirect: 'manual' });
	const cb = new URL(back.headers.get('location')!);
	const done = await c.fetch(cb.pathname + cb.search);
	return done.headers.get('location');
}

describe('disable and enable', () => {
	it('disable ends sessions and stops sign-in; enable lets them back in; one audit row each', async () => {
		const u = await newUser();
		const c = new Client(base());
		expect((await c.signIn(u.email, PASSWORD)).ok).toBe(true);
		const admin = await as('administrator');
		let mark = await maxAuditId();
		expect((await admin.post(`/api/v1/users/${u.id}/disable`)).status).toBe(200);
		let rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['disable user']);
		expect((await c.get('/api/v1/me')).status).toBe(401);
		expect(await signIn(u.email)).toBe(false);
		mark = await maxAuditId();
		expect((await admin.post(`/api/v1/users/${u.id}/enable`)).status).toBe(200);
		rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['enable user']);
		expect(await signIn(u.email)).toBe(true);
	});

	it('you cannot disable or delete yourself', async () => {
		const admin = await as('administrator');
		const me = userOf('administrator').id;
		expect((await admin.post(`/api/v1/users/${me}/disable`)).status).toBe(409);
		expect((await admin.del(`/api/v1/users/${me}`)).status).toBe(409);
	});

	it('only admin.users can disable, enable or delete', async () => {
		const u = await newUser();
		for (const role of ROLES) {
			if (builtinPermissions(role).includes('admin.users')) continue;
			const c = await as(role);
			expect((await c.post(`/api/v1/users/${u.id}/disable`)).status, role).toBe(403);
			expect((await c.post(`/api/v1/users/${u.id}/enable`)).status, role).toBe(403);
			expect((await c.get(`/api/v1/users/${u.id}/deletion`)).status, role).toBe(403);
			expect((await c.del(`/api/v1/users/${u.id}`)).status, role).toBe(403);
		}
	});
});

describe('delete', () => {
	it('a user who never did anything is removed completely', async () => {
		const u = await newUser();
		expect(await signIn(u.email)).toBe(true); // signing in alone doesn't count as work
		const admin = await as('administrator');
		const check = (await admin.get(`/api/v1/users/${u.id}/deletion`)).body;
		expect(check).toMatchObject({ name: u.name, kind: 'remove', records: 0, openFollowUps: [] });
		const mark = await maxAuditId();
		expect((await admin.del(`/api/v1/users/${u.id}`)).body).toEqual({ ok: true, kind: 'remove' });
		expect(await q('select id from "user" where id = $1', [u.id])).toEqual([]);
		expect(await q('select id from account where user_id = $1 union all select id from session where user_id = $1', [u.id])).toEqual([]);
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['delete user']);
		expect(rows[0].meta).toMatchObject({ kind: 'remove', wiped: { password: true } });
		expect(JSON.stringify(rows[0])).not.toMatch(/\$argon2/); // what was wiped, never the secrets
	});

	it('a user with history is soft deleted: no password, passkey or Google sign-in; the name stays; the email is free', async () => {
		const u = await newUser(['clerk']);
		// Connect Google and a passkey, then do some work.
		expect(await googleSignIn(u.email)).toBe('/');
		await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Phone', $2, 'AAAA')`, [u.id, fake('cred')]);
		const c = new Client(base());
		expect((await c.signIn(u.email, PASSWORD)).ok).toBe(true);
		expect((await c.post('/api/v1/people', { firstName: 'Made', lastName: fake() })).status).toBe(201);
		const [batch] = await q(`insert into giving_batch (batch_date, label, opened_by) values ('2026-11-01', 'Counted by the deleted user', $1) returning id`, [u.id]);

		const admin = await as('administrator');
		const check = (await admin.get(`/api/v1/users/${u.id}/deletion`)).body;
		expect(check.kind).toBe('keep_name');
		expect(check.records).toBeGreaterThan(0);
		const mark = await maxAuditId();
		expect((await admin.del(`/api/v1/users/${u.id}`)).body).toEqual({ ok: true, kind: 'keep_name' });

		const row = await one('select name, email, deleted_email, active, deleted_at, person_id from "user" where id = $1', [u.id]);
		expect(row).toMatchObject({ name: u.name, deleted_email: u.email, active: false, person_id: null });
		expect(row.deleted_at).not.toBeNull();
		expect(row.email).not.toBe(u.email);
		for (const t of ['session', 'account', 'two_factor', 'passkey', 'password_reset_token', 'user_role']) {
			expect(await one(`select count(*)::int as n from ${t} where user_id = $1`, [u.id]), t).toEqual({ n: 0 });
		}
		expect((await c.get('/api/v1/me')).status).toBe(401);
		expect(await signIn(u.email)).toBe(false);
		expect(await googleSignIn(u.email)).toBe('/sign-in?google=unknown');

		const rows = await auditSince(mark);
		const del = rows.find((x) => x.action === 'delete' && x.entity === 'user')!;
		expect(del.meta).toMatchObject({ kind: 'keep_name', wiped: { password: true, google: true, passkeys: 1, roles: ['clerk'] } });

		// Their name still shows on the offering they counted.
		const b = await (await as('treasurer')).get(`/api/v1/batches/${batch.id}`);
		expect(b.body.batch.openedByName).toBe(u.name);

		// Hidden from the Users list; listed read-only under Show deleted.
		const users = (await admin.get('/api/v1/users')).body;
		expect(users.map((x: any) => x.id)).not.toContain(u.id);

		// The email can be used for a new account, which signs in normally.
		const again = await admin.post('/api/v1/users', { name: 'Jane Again', email: u.email, password: PASSWORD, roleKeys: ['deacon'] });
		expect(again.status, JSON.stringify(again.body)).toBe(201);
		expect(await signIn(u.email)).toBe(true);
	});

	it('the last administrator cannot be removed', async () => {
		// A second administrator can be deleted; the one left cannot remove, disable or demote themselves.
		const other = await newUser(['administrator']);
		const admin = await as('administrator');
		expect((await admin.del(`/api/v1/users/${other.id}`)).status).toBe(200);
		// The signed-in administrator is now the only one, and cannot remove or disable themselves.
		expect((await admin.del(`/api/v1/users/${userOf('administrator').id}`)).status).toBe(409);
		expect((await admin.patch(`/api/v1/users/${userOf('administrator').id}`, { roleKeys: ['deacon'] })).status).toBe(409);
	});

	it('open follow-ups must be handed over (or unassigned) first', async () => {
		const u = await newUser(['visitation']);
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		await q('update person set follow_up_user_id = $1 where id = $2', [u.id, p.id]);
		const admin = await as('administrator');
		const check = (await admin.get(`/api/v1/users/${u.id}/deletion`)).body;
		expect(check.openFollowUps.map((x: any) => x.id)).toEqual([p.id]);
		expect(check.kind).toBe('keep_name'); // an assignment counts as work

		expect((await admin.del(`/api/v1/users/${u.id}`)).status).toBe(409);
		expect((await admin.api('DELETE', `/api/v1/users/${u.id}`, { followUpsTo: u.id })).status).toBe(400);
		const to = userOf('visitation').id;
		const r = await admin.api('DELETE', `/api/v1/users/${u.id}`, { followUpsTo: to });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(await one('select follow_up_user_id from person where id = $1', [p.id])).toEqual({ follow_up_user_id: to });

		const u2 = await newUser(['visitation']);
		await q('update person set follow_up_user_id = $1 where id = $2', [u2.id, p.id]);
		expect((await admin.api('DELETE', `/api/v1/users/${u2.id}`, { followUpsTo: null })).status).toBe(200);
		expect(await one('select follow_up_user_id from person where id = $1', [p.id])).toEqual({ follow_up_user_id: null });
	});
});
