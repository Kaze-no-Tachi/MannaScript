/**
 * MCP Part 1: off by default (404), discovery documents, dynamic registration, the OAuth code flow with
 * PKCE through the normal sign-in and two-factor, refresh with rotation (and reuse detection), revoke,
 * personal access tokens, Connected apps, and tokens that stop working.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { as, anon, base, userOf } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { REDIRECT, authorizePath, connect, init, personalToken, pkcePair, register, rpc, setMcp, token } from '../helpers/mcp';
import { Client } from '../helpers/client';

afterAll(async () => {
	await setMcp(false);
});

describe('off by default', () => {
	it('answers 404 everywhere while the church setting is off', async () => {
		await setMcp(false);
		const a = anon();
		expect((await a.fetch('/mcp', { method: 'POST' })).status).toBe(404);
		expect((await a.fetch('/.well-known/oauth-authorization-server')).status).toBe(404);
		expect((await a.fetch('/.well-known/oauth-protected-resource/mcp')).status).toBe(404);
		expect((await a.api('POST', '/oauth/register', { redirect_uris: [REDIRECT] })).status).toBe(404);
		expect((await (await as('pastor')).post('/api/v1/apps', { name: 'x', scopes: ['mannascript:read'], days: 5 })).status).toBe(400);
	});
});

describe('with MCP on', () => {
	beforeAll(async () => {
		await setMcp(true);
	});

	it('publishes the protected-resource and authorization-server metadata', async () => {
		const pr = await anon().get('/.well-known/oauth-protected-resource/mcp');
		expect(pr.status).toBe(200);
		expect(pr.body.resource).toMatch(/\/mcp$/);
		expect(pr.body.scopes_supported).toEqual(['mannascript:read', 'mannascript:write']);
		const as_ = (await anon().get('/.well-known/oauth-authorization-server')).body;
		expect(as_).toMatchObject({ code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], grant_types_supported: ['authorization_code', 'refresh_token'] });
		expect(as_.registration_endpoint).toMatch(/\/oauth\/register$/);
	});

	it('asks for a token with a pointer to the metadata', async () => {
		const r = await rpc(null, 'tools/list');
		expect(r.status).toBe(401);
		expect(r.headers.get('www-authenticate')).toMatch(/resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp"/);
		expect((await rpc('msat_' + 'x'.repeat(43), 'tools/list')).status).toBe(401);
	});

	it('registers public clients with https or loopback return addresses only', async () => {
		expect((await register('Bad', 'http://evil.example/cb')).status).toBe(400);
		const ok = await register('Good', 'https://claude.ai/api/mcp/auth_callback');
		expect(ok.status).toBe(201);
		expect(ok.body).toMatchObject({ client_name: 'Good', token_endpoint_auth_method: 'none' });
		expect(ok.body.client_id).toMatch(/^msc_/);
	});

	it('runs the code flow with PKCE through sign-in and two-factor, then refreshes and revokes', async () => {
		const mark = await maxAuditId();
		const t = await connect('pastor');
		expect(t.access_token).toMatch(/^msat_/);
		expect(t.refresh_token).toMatch(/^msrt_/);
		expect(t.scope).toBe('mannascript:read');
		expect((await init(t.access_token)).status).toBe(200);
		const actions = (await auditSince(mark)).map((r) => `${r.action} ${r.entity}`);
		expect(actions).toEqual(expect.arrayContaining(['create oauth_client', 'create oauth_consent', 'create app_token']));
		// Tokens are stored hashed.
		expect(JSON.stringify(await q('select access_hash, refresh_hash from app_token'))).not.toContain(t.access_token);

		// Refresh rotates both tokens; the old access token stops when its replacement is issued.
		const r1 = await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: t.clientId });
		expect(r1.status).toBe(200);
		expect(r1.body.refresh_token).not.toBe(t.refresh_token);
		expect((await init(t.access_token)).status).toBe(401);
		expect((await init(r1.body.access_token)).status).toBe(200);
		// Presenting the old refresh token again ends the whole grant.
		expect((await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: t.clientId })).status).toBe(400);
		expect((await init(r1.body.access_token)).status).toBe(401);

		// A fresh grant, revoked by the app.
		const t2 = await connect('pastor');
		await fetch(base() + '/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${t2.refresh_token}` });
		expect((await init(t2.access_token)).status).toBe(401);
	});

	it('refuses a wrong verifier, a reused code, and a code for another client', async () => {
		const reg = (await register()).body;
		const { verifier, challenge } = pkcePair();
		const path = authorizePath(reg.client_id, challenge);
		const c = await as('clerk', true);
		const allow = await c.form(path.replace('/oauth/authorize?', '/oauth/authorize?/allow&'), {});
		expect(allow.status).toBe(303);
		const back = new URL(allow.headers.get('location')!);
		expect(back.searchParams.get('state')).toBe('st-1');
		const code = back.searchParams.get('code')!;
		expect((await token({ grant_type: 'authorization_code', code, code_verifier: pkcePair().verifier, client_id: reg.client_id, redirect_uri: REDIRECT })).body.error).toBe('invalid_grant');
		const other = (await register()).body;
		expect((await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: other.client_id, redirect_uri: REDIRECT })).body.error).toBe('invalid_grant');
		// The failed tries above did not use the code up; it works once, then never again.
		expect((await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: REDIRECT })).status).toBe(200);
		expect((await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: REDIRECT })).status).toBe(400);
	});

	it('sends a signed-out user to sign in, and Deny tells the app no', async () => {
		const reg = (await register()).body;
		const path = authorizePath(reg.client_id, pkcePair().challenge);
		const r = await anon().fetch(path, { headers: { accept: 'text/html' } });
		expect(r.status).toBe(303);
		expect(r.headers.get('location')).toMatch(/^\/sign-in\?next=%2Foauth%2Fauthorize/);
		const c = await as('clerk', true);
		const page = await (await c.fetch(path, { headers: { accept: 'text/html' } })).text();
		expect(page).toContain('Connect Test client?');
		expect(page).toContain('Never pastoral notes');
		const deny = await c.form(path.replace('/oauth/authorize?', '/oauth/authorize?/deny&'), {});
		expect(new URL(deny.headers.get('location')!).searchParams.get('error')).toBe('access_denied');
		// An unregistered return address is shown on the page, never redirected to.
		const bad = await c.fetch(authorizePath(reg.client_id, pkcePair().challenge, { redirect: 'https://elsewhere.example/cb' }), { headers: { accept: 'text/html' } });
		expect(bad.status).toBe(400);
	});

	it('personal access tokens: at most 90 days, listed in Connected apps, and Disconnect ends them', async () => {
		const c = await as('clerk');
		expect((await c.post('/api/v1/apps', { name: 'Too long', scopes: ['mannascript:read'], days: 91 })).status).toBe(400);
		let mark = await maxAuditId();
		const pat = await personalToken('clerk');
		let rows = await auditSince(mark);
		expect(rows.map((r) => `${r.action} ${r.entity}`)).toEqual(['create app_token']);
		expect(JSON.stringify(rows)).not.toContain(pat.token);
		expect(pat.token).toMatch(/^mspat_/);
		expect((await init(pat.token)).status).toBe(200);
		const list = (await c.get('/api/v1/apps')).body.apps;
		expect(list.find((x: any) => x.id === pat.id)).toMatchObject({ kind: 'personal' });
		expect(JSON.stringify(list)).not.toContain(pat.token);
		// Someone else cannot see or disconnect it; an administrator can.
		expect((await (await as('pastor')).get(`/api/v1/apps?user=${userOf('clerk').id}`)).status).toBe(403);
		expect((await (await as('pastor')).del(`/api/v1/apps/${pat.id}`)).status).toBe(404);
		expect((await (await as('administrator')).get(`/api/v1/apps?user=${userOf('clerk').id}`)).body.apps.map((x: any) => x.id)).toContain(pat.id);
		mark = await maxAuditId();
		expect((await (await as('administrator')).del(`/api/v1/apps/${pat.id}`)).status).toBe(200);
		rows = await auditSince(mark);
		expect(rows.map((r) => `${r.action} ${r.entity} ${r.entity_id}`)).toEqual([`delete app_token ${pat.id}`]);
		expect((await init(pat.token)).status).toBe(401);
	});

	it('tokens stop working when MCP is turned off, and when the user is disabled', async () => {
		const pat = await personalToken('deacon');
		expect((await init(pat.token)).status).toBe(200);
		await setMcp(false);
		expect((await init(pat.token)).status).toBe(404);
		await setMcp(true);
		expect((await init(pat.token)).status).toBe(200);
		const admin = await as('administrator');
		const id = userOf('deacon').id;
		expect((await admin.post(`/api/v1/users/${id}/disable`)).status).toBeLessThan(300);
		expect((await init(pat.token)).status).toBe(401);
		expect((await q(`select revoked_at from app_token where id = $1`, [pat.id]))[0].revoked_at).not.toBeNull();
		await admin.post(`/api/v1/users/${id}/enable`);
		// Turning the account back on does not bring old tokens back.
		expect((await init(pat.token)).status).toBe(401);
		// The deacon signs in again for later tests.
		await as('deacon', true);
	});

	it('refuses plain HTTP anywhere but localhost', async () => {
		const { secureRequest } = await import('../../src/lib/server/mcp/tokens');
		expect(secureRequest(new URL('http://church.example.org/mcp'))).toBe(false);
		expect(secureRequest(new URL('https://church.example.org/mcp'))).toBe(true);
		expect(secureRequest(new URL('http://localhost:5199/mcp'))).toBe(true);
		void Client;
	});
});
