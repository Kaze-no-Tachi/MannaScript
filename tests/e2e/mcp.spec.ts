/**
 * MCP screens: an administrator turns MCP on; a user makes a personal access token (shown once) and
 * disconnects it; the consent screen's Allow returns to the app with a code (the content security policy
 * lets that redirect through). Screenshots in docs/screenshots/mcp/.
 */
import { test, expect, type Page } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const PASSWORD = 'demo-password-1';
const SHOTS = 'docs/screenshots/mcp';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test.describe.configure({ mode: 'serial' });

test('the administrator turns MCP on; a person makes a token, sees it once, and disconnects it', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'admin@example.org');
	await page.goto('/settings/church');
	await page.waitForLoadState('networkidle');
	const section = page.locator('#integrations');
	await expect(section).toContainText('sent to the AI service');
	const box = section.getByLabel('Allow AI assistants (MCP)');
	await expect(async () => {
		if (!(await box.isChecked())) await box.check();
		await expect(section.getByRole('status')).toContainText('Saved', { timeout: 2000 });
	}).toPass({ timeout: 30_000 });
	await section.screenshot({ path: `${SHOTS}/integrations.png` });

	await page.goto('/settings/account');
	await page.waitForLoadState('networkidle');
	const apps = page.getByTestId('connected-apps');
	await expect(apps.getByLabel('Name')).toBeVisible();
	await apps.getByLabel('Name').fill('Claude Code on the office laptop');
	await apps.getByLabel('Works for (days)').fill('30');
	await apps.getByRole('button', { name: 'Make a token' }).click();
	const tok = apps.locator('code.tok');
	await expect(tok).toHaveText(/^mspat_/);
	await page.locator('#apps').screenshot({ path: `${SHOTS}/connected-apps.png` });
	const value = (await tok.textContent())!.trim();
	const ok = await page.request.post('/mcp', { headers: { authorization: `Bearer ${value}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } } } });
	expect(ok.status()).toBe(200);
	await apps.getByRole('button', { name: 'Done' }).click();
	await expect(tok).toHaveCount(0);
	page.once('dialog', (d) => d.accept());
	await apps.getByRole('listitem').filter({ hasText: 'Claude Code on the office laptop' }).getByRole('button', { name: 'Disconnect' }).click();
	await expect(apps.getByRole('listitem').filter({ hasText: 'Claude Code on the office laptop' })).toHaveCount(0);
	const gone = await page.request.post('/mcp', { headers: { authorization: `Bearer ${value}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, data: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
	expect(gone.status()).toBe(401);
});

test('the consent screen: Allow goes back to the app with a code', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signIn(page, 'clerk@example.org');
	const redirect = 'http://127.0.0.1:33419/callback';
	const reg = await (await page.request.post('/oauth/register', { data: { client_name: 'Claude', redirect_uris: [redirect] } })).json();
	const challenge = createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url');
	const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'e2e', scope: 'mannascript:read mannascript:write' });
	// A local app's callback, as Claude Code runs one (a route would not see a request reached by redirect).
	let callback: URL | null = null;
	const server = createServer((req, res) => {
		callback = new URL(req.url ?? '/', redirect);
		res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Back in the app</p>');
	});
	await new Promise<void>((done) => server.listen(33419, '127.0.0.1', done));
	await page.goto(`/oauth/authorize?${q}`);
	await expect(page.getByRole('heading', { name: 'Connect Claude?' })).toBeVisible();
	await expect(page.getByText('Never pastoral notes')).toBeVisible();
	await expect(page.getByText('never records money')).toBeVisible();
	await page.screenshot({ path: `${SHOTS}/consent.png`, fullPage: true });
	await page.getByRole('button', { name: 'Allow' }).click();
	await expect(page.getByText('Back in the app')).toBeVisible();
	expect(callback!.searchParams.get('code')).toMatch(/^msac_/);
	expect(callback!.searchParams.get('state')).toBe('e2e');
	server.close();
});

test("Claude's connector finishes OAuth: the code exchanged server to server with no Origin, then tools/list", async ({ page, baseURL }) => {
	await signIn(page, 'clerk@example.org');
	const redirect = 'http://127.0.0.1:33420/callback';
	const reg = await (await page.request.post('/oauth/register', { data: { client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none' } })).json();
	const verifier = randomBytes(32).toString('base64url');
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'connector', scope: 'mannascript:read' });
	let callback: URL | null = null;
	const server = createServer((req, res) => {
		callback = new URL(req.url ?? '/', redirect);
		res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Back in the app</p>');
	});
	await new Promise<void>((done) => server.listen(33420, '127.0.0.1', done));
	try {
		await page.goto(`/oauth/authorize?${q}`);
		await page.getByRole('button', { name: 'Allow' }).click();
		await expect(page.getByText('Back in the app')).toBeVisible();
	} finally {
		server.close();
	}
	const code = callback!.searchParams.get('code')!;
	// The token request as Claude's servers send it: form-encoded, no Origin, no cookies (Node's fetch sends neither).
	const tokenRes = await fetch(`${baseURL}/oauth/token`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: redirect }).toString()
	});
	const tok = await tokenRes.json();
	expect(tokenRes.status, JSON.stringify(tok)).toBe(200);
	expect(tok.access_token).toMatch(/^msat_/);
	const mcp = (id: number, method: string, params: unknown = {}) =>
		fetch(`${baseURL}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
	expect((await mcp(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } })).status).toBe(200);
	const list = await mcp(2, 'tools/list');
	expect(list.status).toBe(200);
	const tools = (await list.json()).result.tools.map((t: { name: string }) => t.name);
	expect(tools).toEqual(expect.arrayContaining(['search_people']));
	// Revoke, also server to server with no Origin.
	const rev = await fetch(`${baseURL}/oauth/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: tok.refresh_token, client_id: reg.client_id }).toString() });
	expect(rev.status).toBe(200);
	expect((await mcp(3, 'tools/list')).status).toBe(401);
});

test.afterAll(async ({ browser }) => {
	const page = await browser.newPage();
	await signIn(page, 'admin@example.org');
	await page.request.patch('/api/v1/settings/church', { data: { mcpEnabled: false } });
	await page.close();
});
