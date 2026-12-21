/**
 * Cross-site request forgery: a form-encoded POST, PUT, PATCH or DELETE (the kinds a browser sends from
 * another site without asking) is refused unless its Origin is this app's. Exact paths only, never
 * prefixes: the OAuth token and revoke endpoints and the MCP endpoint are reached server to server with
 * no Origin, and never use cookies for authorization (PKCE, refresh tokens and bearer tokens).
 */
const FORM_TYPES = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const CSRF_EXEMPT = new Set(['/oauth/token', '/oauth/revoke', '/mcp']);
export function crossSiteForm(method: string, contentType: string | null, origin: string | null, url: URL): boolean {
	if (!UNSAFE_METHODS.has(method)) return false;
	const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
	if (!FORM_TYPES.has(type)) return false;
	if (CSRF_EXEMPT.has(url.pathname)) return false;
	return origin !== url.origin;
}
