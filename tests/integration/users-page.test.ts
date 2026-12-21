/**
 * Settings › Users and one user's page (users-page.md): sign out one session or everywhere, reset
 * two-factor (audited), failed sign-ins counted from the audit log, Recent activity only with audit.view,
 * and a user's own page limited to their account, sign-ins, sessions and apps.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Client } from '../helpers/client';
import { as, base, userOf } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { fake } from '../helpers/fixtures';
import { loadActor, systemActor } from '../../src/lib/server/actor';

afterAll(async () => {
	await (await import('../../src/lib/server/db')).closeDb();
});

const PASSWORD = 'users-page-password-1';

async function newUser(opts: { password?: boolean; roleKeys?: string[] } = {}) {
	const email = `${fake('up').toLowerCase()}@example.org`;
	const r = await (await as('administrator')).post('/api/v1/users', { name: `Sam ${fake('Example')}`, email, password: opts.password === false ? undefined : PASSWORD, roleKeys: opts.roleKeys ?? ['deacon'] });
	expect(r.status, JSON.stringify(r.body)).toBe(201);
	return { id: r.body.user.id as string, name: r.body.user.name as string, email };
}
async function signedIn(email: string) {
	const c = new Client(base());
	expect((await c.signIn(email, PASSWORD)).ok).toBe(true);
	return c;
}
const detail = async (actorUserId: string | null, id: string, perms?: string[]) => {
	const { getUserDetail } = await import('../../src/lib/server/userAdmin');
	const a = actorUserId ? await loadActor(actorUserId) : systemActor(perms as never);
	return getUserDetail(a, id);
};

describe('sessions', () => {
	it('sign out everywhere ends every session, and is audited', async () => {
		const u = await newUser();
		const c1 = await signedIn(u.email);
		const c2 = await signedIn(u.email);
		expect((await c1.get('/api/v1/me')).status).toBe(200);
		const mark = await maxAuditId();
		const r = await (await as('administrator')).del(`/api/v1/users/${u.id}/sessions`);
		expect(r.status).toBe(200);
		expect(r.body.ended).toBe(2);
		expect((await c1.get('/api/v1/me')).status).toBe(401);
		expect((await c2.get('/api/v1/me')).status).toBe(401);
		expect((await one(`select count(*)::int as n from session where user_id = $1`, [u.id])).n).toBe(0);
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity} ${x.entity_id}`)).toEqual([`sign_out session ${u.id}`]);
		expect(rows[0].meta).toMatchObject({ everywhere: true, ended: 2, byAdmin: true });
	});

	it('signing yourself out everywhere keeps the session you are using', async () => {
		const u = await newUser();
		const c1 = await signedIn(u.email);
		const c2 = await signedIn(u.email);
		const r = await c1.del(`/api/v1/users/${u.id}/sessions`);
		expect(r.status).toBe(200);
		expect(r.body.ended).toBe(1);
		expect((await c1.get('/api/v1/me')).status).toBe(200);
		expect((await c2.get('/api/v1/me')).status).toBe(401);
	});

	it('signs out one session, listed on the page with its device', async () => {
		const u = await newUser();
		const c1 = await signedIn(u.email);
		const c2 = await signedIn(u.email);
		await q(`update session set user_agent = $2 where user_id = $1`, [u.id, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36']);
		const d = await detail(userOf('administrator').id, u.id);
		expect(d.sessions).toHaveLength(2);
		expect(d.sessions[0].device).toBe('Chrome on Windows');
		expect(d.signIn.last?.method).toBe('password');
		const admin = await as('administrator');
		expect((await admin.del(`/api/v1/users/${u.id}/sessions/${d.sessions[0].id}`)).status).toBe(200);
		expect((await admin.del(`/api/v1/users/${u.id}/sessions/${d.sessions[0].id}`)).status).toBe(404);
		const alive = [(await c1.get('/api/v1/me')).status, (await c2.get('/api/v1/me')).status].sort();
		expect(alive).toEqual([200, 401]);
	});

	it('someone else cannot see or end your sessions without admin.users', async () => {
		const u = await newUser();
		const clerk = await as('clerk');
		expect((await clerk.del(`/api/v1/users/${u.id}/sessions`)).status).toBe(403);
		expect((await clerk.del(`/api/v1/users/${u.id}/sessions/nope`)).status).toBe(403);
		expect((await clerk.del(`/api/v1/users/${u.id}/two-factor`)).status).toBe(403);
	});
});

describe('two-factor reset', () => {
	it('removes the authenticator, turns two-factor off, and is audited', async () => {
		const u = await newUser();
		await q(`insert into two_factor (id, secret, backup_codes, user_id) values ($1, 'secret', 'codes', $2)`, [randomUUID(), u.id]);
		await q(`update "user" set two_factor_enabled = true where id = $1`, [u.id]);
		const mark = await maxAuditId();
		const r = await (await as('administrator')).del(`/api/v1/users/${u.id}/two-factor`);
		expect(r.status).toBe(200);
		expect((await one(`select count(*)::int as n from two_factor where user_id = $1`, [u.id])).n).toBe(0);
		expect((await one(`select two_factor_enabled from "user" where id = $1`, [u.id])).two_factor_enabled).toBe(false);
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity} ${x.entity_id}`)).toEqual([`two_factor_disabled user ${u.id}`]);
		expect(rows[0].meta).toMatchObject({ reset: true, byAdmin: true, removed: 1 });
		expect(rows[0].before).toEqual({ twoFactorEnabled: true });
	});
});

describe('failed sign-ins', () => {
	it('are counted from the audit log, with the last few listed', async () => {
		const u = await newUser();
		for (let i = 0; i < 3; i++) expect((await new Client(base()).signIn(u.email, 'not-the-password-1')).ok).toBe(false);
		const d = await detail(userOf('administrator').id, u.id);
		expect(d.signIn.failed.count).toBe(3);
		expect(d.signIn.failed.recent).toHaveLength(3);
		expect(d.signIn.lockedUntil).toBeNull();
		expect(d.signIn.last).toBeNull();
	});
});

describe("a user's page", () => {
	it('shows Recent activity only to holders of audit.view', async () => {
		const u = await newUser();
		const withAudit = await detail(null, u.id, ['admin.users', 'audit.view']);
		expect(withAudit.full).toBe(true);
		expect(Array.isArray(withAudit.activity)).toBe(true);
		const without = await detail(null, u.id, ['admin.users']);
		expect(without.full).toBe(true);
		expect(without.activity).toBeNull();
	});

	it('a user sees only their own page, without roles, invite, activity or the danger zone', async () => {
		const deacon = await as('deacon');
		const me = userOf('deacon').id;
		const other = userOf('clerk').id;
		expect((await deacon.fetch(`/settings/users/${other}`, { headers: { accept: 'text/html' } })).status).toBe(403);
		const res = await deacon.fetch(`/settings/users/${me}`, { headers: { accept: 'text/html' } });
		expect(res.status).toBe(200);
		const html = await res.text();
		for (const s of ['Account', 'Sign-in and security', 'Sessions', 'Connected apps']) expect(html, s).toContain(s);
		for (const s of ['Roles and access', 'Recent activity', 'Danger zone', 'Change roles']) expect(html, s).not.toContain(s);
		const d = await detail(me, me);
		expect(d.full).toBe(false);
		expect(d.roles).toEqual([]);
		expect(d.invite).toBeNull();
		expect(d.activity).toBeNull();

		const admin = await as('administrator');
		const full = await (await admin.fetch(`/settings/users/${other}`, { headers: { accept: 'text/html' } })).text();
		for (const s of ['Roles and access', 'Recent activity', 'Danger zone']) expect(full, s).toContain(s);
	});

	it('shows the invite until they sign in', async () => {
		const u = await newUser({ password: false });
		const d = await detail(userOf('administrator').id, u.id);
		expect(d.invite?.status).toBe('pending');
		expect(d.account.lastActive).toBe('Invite not used');
		await q(`update password_reset_token set expires_at = now() - interval '1 hour' where user_id = $1`, [u.id]);
		expect((await detail(userOf('administrator').id, u.id)).invite?.status).toBe('expired');

		const v = await newUser();
		expect((await detail(userOf('administrator').id, v.id)).invite?.status).toBe('none');
		await signedIn(v.email);
		const after = await detail(userOf('administrator').id, v.id);
		expect(after.invite).toBeNull();
		expect(after.account.lastActive).toBe('Active now');
	});

	it('edits the email, refusing one another user has', async () => {
		const u = await newUser();
		const admin = await as('administrator');
		const email = `${fake('moved').toLowerCase()}@example.org`;
		const r = await admin.patch(`/api/v1/users/${u.id}`, { email: email.toUpperCase() });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body.email).toBe(email);
		expect((await admin.patch(`/api/v1/users/${u.id}`, { email: userOf('clerk').email })).status).toBe(409);
	});

	it('an administrator removes one passkey; it is audited', async () => {
		const u = await newUser();
		const [pk] = await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Work laptop', $2, 'pk') returning id`, [u.id, randomUUID()]);
		const mark = await maxAuditId();
		const r = await (await as('administrator')).del(`/api/v1/users/${u.id}/passkeys/${pk.id}`);
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect((await one(`select count(*)::int as n from passkey where user_id = $1`, [u.id])).n).toBe(0);
		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['delete passkey']);
	});
});

describe('the list', () => {
	it('shows last active, the two-factor chip and the counts', async () => {
		const { listUsersForPage } = await import('../../src/lib/server/userAdmin');
		const never = await newUser();
		const invited = await newUser({ password: false });
		const active = await newUser();
		await signedIn(active.email);
		const list = await listUsersForPage(await loadActor(userOf('administrator').id));
		const row = (id: string) => list.users.find((x) => x.id === id)!;
		expect(row(never.id).lastActive).toBe('Never signed in');
		expect(row(invited.id).lastActive).toBe('Invite not used');
		expect(row(invited.id).password).toBe(false);
		expect(row(active.id).lastActive).toBe('Active now');
		expect(row(active.id).password).toBe(true);
		expect(row(active.id).twoFactor).toBe('off');
		expect(list.counts.active + list.counts.disabled).toBe(list.users.length);
		expect(list.counts.neverSignedIn).toBeGreaterThanOrEqual(2);
	});
});
