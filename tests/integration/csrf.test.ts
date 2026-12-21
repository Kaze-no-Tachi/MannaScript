/**
 * Cross-site form posts are refused by the app's own check (src/lib/server/csrf.ts), except at the OAuth
 * token and revoke endpoints, which Claude's connector reaches server to server with no Origin.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { base, userOf } from '../helpers/session';
import { REDIRECT, register, setMcp, token } from '../helpers/mcp';

const form = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
	fetch(base() + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', ...headers }, body: new URLSearchParams(fields).toString() });

describe('cross-site form posts', () => {
	beforeAll(async () => {
		await setMcp(true);
	});
	afterAll(async () => {
		await setMcp(false);
	});

	it('lets a form post to /oauth/token with no Origin reach the handler', async () => {
		const client = (await register('Claude', REDIRECT)).body.client_id;
		const r = await token({ grant_type: 'authorization_code', code: 'msac_not-a-real-code', code_verifier: 'x'.repeat(43), client_id: client, redirect_uri: REDIRECT });
		expect(r.status).toBe(400);
		expect(r.body.error).toBe('invalid_grant');
	});

	it('lets a form post to /oauth/revoke with no Origin reach the handler', async () => {
		const r = await fetch(base() + '/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'token=msrt_unknown' });
		expect(r.status).toBe(200);
	});

	it('refuses a cross-site or Origin-less form post to a page action, and takes a same-origin one', async () => {
		const u = userOf('clerk');
		const fields = { email: u.email, password: 'not-the-password' };
		const evil = await form('/sign-in', fields, { origin: 'https://evil.example' });
		expect(evil.status).toBe(403);
		expect(await evil.text()).toMatch(/Cross-site form submissions are not allowed/);
		expect((await form('/sign-in', fields)).status).toBe(403);
		// Same origin: the action runs (a wrong password is a 400 from the action itself).
		expect((await form('/sign-in', fields, { origin: base() })).status).toBe(400);
		// Only the exact exempt paths: one that merely starts the same way is checked.
		expect((await form('/oauth/token/x', {}, {})).status).toBe(403);
		// Visit-link and pass pages send no-referrer, so the phone posts with Origin: null: taken from the
		// same origin (or an older phone that does not say), refused when the browser says it came from elsewhere.
		const pass = (fetchSite?: string) => form('/pass?/send', { email: 'nobody@example.org' }, { origin: 'null', ...(fetchSite ? { 'sec-fetch-site': fetchSite } : {}) });
		expect((await pass('same-origin')).status).not.toBe(403);
		expect((await pass()).status).not.toBe(403);
		expect((await pass('cross-site')).status).toBe(403);
		expect((await form('/v/not-a-real-token?/report', { result: 'visited' }, { origin: 'null', 'sec-fetch-site': 'same-origin' })).status).not.toBe(403);
		expect((await form('/v/not-a-real-token?/report', { result: 'visited' }, { origin: 'https://evil.example' })).status).toBe(403);
		// Not a form: the JSON API is not this check's business (it is refused for want of a session).
		expect((await fetch(base() + '/api/v1/people', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
	});
});
