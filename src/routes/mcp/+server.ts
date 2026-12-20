/**
 * The MCP endpoint (Streamable HTTP, stateless: one server per request). 404 when the church setting is
 * off; HTTPS except on localhost; a bearer token from OAuth or a personal access token. Without a valid
 * token the answer is 401 with the protected-resource metadata address, so clients can start sign-in.
 */
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CORS, guard, preflight } from '#lib/server/mcp/http';
import { origin, resolveBearer } from '#lib/server/mcp/tokens';
import { buildServer } from '#lib/server/mcp/server';
import type { RequestHandler } from './$types';

function unauthorized(why: 'invalid_token' | 'missing') {
	const meta = `${origin()}/.well-known/oauth-protected-resource/mcp`;
	const challenge = why === 'missing' ? `Bearer resource_metadata="${meta}"` : `Bearer error="invalid_token", error_description="The token is not valid.", resource_metadata="${meta}"`;
	return new Response(JSON.stringify({ error: 'invalid_token', error_description: 'Sign in again or use a valid token.' }), { status: 401, headers: { ...CORS, 'Content-Type': 'application/json', 'WWW-Authenticate': challenge } });
}

const handle: RequestHandler = async ({ url, request, locals }) => {
	await guard(url);
	const auth = request.headers.get('authorization') ?? '';
	const m = auth.match(/^Bearer\s+(\S+)$/i);
	if (!m) return unauthorized('missing');
	const ctx = await resolveBearer(m[1], locals.ip ?? null);
	if (!ctx) {
		console.warn('[mcp] refused an unknown, expired or revoked token');
		return unauthorized('invalid_token');
	}
	const server = buildServer(ctx);
	const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
	await server.connect(transport);
	try {
		const res = await transport.handleRequest(request);
		const headers = new Headers(res.headers);
		for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
		headers.set('Cache-Control', 'no-store');
		return new Response(res.body, { status: res.status, headers });
	} finally {
		void server.close();
	}
};

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
export const OPTIONS: RequestHandler = async () => preflight();
