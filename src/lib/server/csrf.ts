/**
 * Cross-site request forgery: a form-encoded POST, PUT, PATCH or DELETE (the kinds a browser sends from
 * another site without asking) is refused unless its Origin is this app's. Exact paths only, never
 * prefixes: the OAuth token and revoke endpoints and the MCP endpoint are reached server to server with
 * no Origin, and never use cookies for authorization (PKCE, refresh tokens and bearer tokens).
 */
const FORM_TYPES = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const CSRF_EXEMPT = new Set(['/oauth/token', '/oauth/revoke', '/mcp']);

/** Visit links (/v/...) and passes (/pass...): pages reached by a token, with no session. */
export const isLinkPath = (path: string) => path === '/pass' || path.startsWith('/pass/') || path.startsWith('/v/');

/**
 * fetchSite is the browser's Sec-Fetch-Site header (scripts cannot set it). Link pages send
 * Referrer-Policy: no-referrer, so a browser posts their own forms with Origin: null. There, null is
 * taken unless the browser says the post came from somewhere else: their forms are authorized by the
 * token in the address or the pass cookie, which is SameSite=Lax and so never sent on a cross-site post.
 * Older phones send no Sec-Fetch-Site; that is why it may be missing.
 */
export function crossSiteForm(method: string, contentType: string | null, origin: string | null, url: URL, fetchSite: string | null = null): boolean {
	if (!UNSAFE_METHODS.has(method)) return false;
	const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
	if (!FORM_TYPES.has(type)) return false;
	if (CSRF_EXEMPT.has(url.pathname)) return false;
	if (origin === url.origin) return false;
	if (origin === 'null' && isLinkPath(url.pathname) && (fetchSite === null || fetchSite === 'same-origin')) return false;
	return true;
}
