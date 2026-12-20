/** Shared HTTP bits for the MCP and OAuth endpoints: CORS for metadata, no caching, the HTTPS rule. */
import { error, json } from '@sveltejs/kit';
import { mcpEnabled, secureRequest } from './tokens';

export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id' };
export const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

/** 404 unless the church turned MCP on; 403 over plain HTTP anywhere but localhost (logged). */
export async function guard(url: URL) {
	if (!(await mcpEnabled())) error(404, 'Not found');
	if (!secureRequest(url)) {
		console.warn('[mcp] refused a request over plain HTTP:', url.pathname);
		error(403, 'MCP needs HTTPS.');
	}
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });
export const meta = (body: unknown) => json(body, { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
