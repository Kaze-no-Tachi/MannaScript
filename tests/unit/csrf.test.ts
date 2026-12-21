import { describe, it, expect } from 'vitest';
import { crossSiteForm } from '../../src/lib/server/csrf';

const app = 'https://church.example.org';
const at = (path: string) => new URL(app + path);
const FORM = 'application/x-www-form-urlencoded';

describe('cross-site form check', () => {
	it('refuses a form post from another site or with no Origin', () => {
		expect(crossSiteForm('POST', FORM, 'https://evil.example', at('/sign-in'))).toBe(true);
		expect(crossSiteForm('POST', FORM, null, at('/sign-in'))).toBe(true);
		expect(crossSiteForm('DELETE', 'multipart/form-data; boundary=x', 'https://evil.example', at('/api/v1/people/1'))).toBe(true);
		expect(crossSiteForm('PATCH', 'text/plain;charset=UTF-8', null, at('/api/v1/settings/church'))).toBe(true);
	});
	it('lets a same-origin form post through, and anything that is not a form', () => {
		expect(crossSiteForm('POST', FORM, app, at('/sign-in'))).toBe(false);
		expect(crossSiteForm('POST', 'application/json', null, at('/api/v1/people'))).toBe(false);
		expect(crossSiteForm('GET', FORM, null, at('/sign-in'))).toBe(false);
	});
	it('takes Origin: null on visit-link and pass pages (no-referrer) unless the browser says the post came from elsewhere', () => {
		for (const p of ['/pass', '/pass/in/abc', '/pass/class/x', '/v/tok123']) {
			expect(crossSiteForm('POST', FORM, 'null', at(p), 'same-origin'), p).toBe(false);
			expect(crossSiteForm('POST', FORM, 'null', at(p), null), `${p} (older phone)`).toBe(false);
			expect(crossSiteForm('POST', FORM, 'null', at(p), 'cross-site'), `${p} cross-site`).toBe(true);
			expect(crossSiteForm('POST', FORM, 'https://evil.example', at(p), null), `${p} other origin`).toBe(true);
		}
		// Anywhere else, null is refused even from the same origin: those pages send their real Origin.
		expect(crossSiteForm('POST', FORM, 'null', at('/sign-in'), 'same-origin')).toBe(true);
		expect(crossSiteForm('POST', FORM, 'null', at('/passwords'), 'same-origin')).toBe(true);
		expect(crossSiteForm('POST', FORM, 'null', at('/visits'), 'same-origin')).toBe(true);
	});
	it('exempts exactly the OAuth token and revoke endpoints and /mcp, never what starts with them', () => {
		for (const p of ['/oauth/token', '/oauth/revoke', '/mcp']) expect(crossSiteForm('POST', FORM, null, at(p)), p).toBe(false);
		for (const p of ['/oauth/token/x', '/oauth/tokens', '/oauth/revoke/', '/mcp/x', '/mcpx', '/oauth/authorize', '/oauth/register']) expect(crossSiteForm('POST', FORM, null, at(p)), p).toBe(true);
	});
});
