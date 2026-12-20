/** MCP test helpers: turn the church setting on or off, connect a client through OAuth, call tools. */
import { createHash, randomBytes } from 'node:crypto';
import { as, anon, base, type RoleKey } from './session';
import { Client, totp } from './client';
import { q } from './db';
import { inject } from 'vitest';

export async function setMcp(on: boolean) {
	await q(`update setting set value = jsonb_set(value, '{mcpEnabled}', $1::jsonb) where key = 'church'`, [JSON.stringify(on)]);
}

export const REDIRECT = 'http://127.0.0.1:33418/callback';

export async function register(name = 'Test client', redirect = REDIRECT) {
	const r = await anon().api('POST', '/oauth/register', { client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: 'none' });
	return r;
}

const b64url = (b: Buffer) => b.toString('base64url');
export function pkcePair() {
	const verifier = b64url(randomBytes(32));
	return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}

export function authorizePath(clientId: string, challenge: string, opts: { scope?: string; state?: string; redirect?: string } = {}) {
	const p = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: opts.redirect ?? REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: opts.state ?? 'st-1', scope: opts.scope ?? 'mannascript:read' });
	return `/oauth/authorize?${p}`;
}

export async function token(fields: Record<string, string>) {
	const res = await fetch(base() + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
	return { status: res.status, body: (await res.json()) as any };
}

/** Signs in through the consent screen (password, two-factor when the account has it) and returns tokens. */
export async function connect(role: RoleKey, scope = 'mannascript:read') {
	const reg = (await register()).body;
	const { verifier, challenge } = pkcePair();
	const path = authorizePath(reg.client_id, challenge, { scope });
	const c = new Client(base());
	const u = inject('users')[role];
	const r1 = await c.fetch(path, { headers: { accept: 'text/html' } });
	const next = decodeURIComponent((r1.headers.get('location') ?? '').split('next=')[1] ?? '');
	const s1 = await c.form('/sign-in', { email: u.email, password: u.password, next });
	let loc = s1.headers.get('location') ?? '';
	if (loc.startsWith('/two-factor')) loc = (await c.form('/two-factor', { code: totp(u.totp!), next })).headers.get('location') ?? '';
	const allow = await c.form(path.replace('/oauth/authorize?', '/oauth/authorize?/allow&'), {});
	const code = new URL(allow.headers.get('location')!).searchParams.get('code')!;
	const t = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: REDIRECT });
	return { ...t.body, clientId: reg.client_id } as { access_token: string; refresh_token: string; clientId: string; scope: string };
}

/** A personal access token for a role, through Settings › Connected apps. */
export async function personalToken(role: RoleKey, scopes = ['mannascript:read'], days = 30) {
	return (await (await as(role)).post('/api/v1/apps', { name: `Test ${role} ${Date.now()}`, scopes, days })).body as { id: string; token: string };
}

let rpcId = 0;
/** One JSON-RPC request to /mcp with a bearer token. */
export async function rpc(tokenValue: string | null, method: string, params: unknown = {}) {
	const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
	if (tokenValue) headers.authorization = `Bearer ${tokenValue}`;
	const res = await fetch(base() + '/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
	const text = await res.text();
	let body: any = text;
	try {
		body = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	return { status: res.status, body, headers: res.headers };
}

export const init = (t: string) => rpc(t, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });

/** Calls a tool: returns { text, isError, data } (data: the JSON after the summary). */
export async function callTool(t: string, name: string, args: Record<string, unknown> = {}) {
	const r = await rpc(t, 'tools/call', { name, arguments: args });
	const res = r.body?.result;
	const text: string = res?.content?.[0]?.text ?? JSON.stringify(r.body);
	const at = text.indexOf('\n\n');
	let data: any = null;
	if (!res?.isError && at >= 0) {
		try {
			data = JSON.parse(text.slice(at + 2));
		} catch {
			data = null;
		}
	}
	return { status: r.status, text, isError: Boolean(res?.isError) || Boolean(r.body?.error), data, raw: r.body };
}
