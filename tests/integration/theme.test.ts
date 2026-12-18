/** UI restyle: the per-user color theme. */
import { describe, it, expect, afterAll } from 'vitest';
import { anon, as } from '../helpers/session';
import { auditSince, maxAuditId } from '../helpers/db';

const htmlTag = (html: string) => html.match(/<html[^>]*>/)![0];

afterAll(async () => {
	await (await as('deacon')).patch('/api/v1/me/preferences', { theme: 'system' });
});

describe('color theme', () => {
	it('defaults to the device setting, resolved before first paint by the inline script', async () => {
		const html = await (await (await as('deacon')).fetch('/', { headers: { accept: 'text/html' } })).text();
		expect(htmlTag(html)).toContain('data-theme-pref="system"');
		expect(htmlTag(html)).not.toContain('data-theme="');
		expect(html).toContain("matchMedia('(prefers-color-scheme: dark)')");
	});

	it('puts a saved choice on <html> in the first response, and writes an audit row', async () => {
		const c = await as('deacon');
		const mark = await maxAuditId();
		const r = await c.patch('/api/v1/me/preferences', { theme: 'dark' });
		expect(r.status).toBe(200);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'update', entity: 'user', before: { theme: 'system' }, after: { theme: 'dark' } });
		for (const path of ['/', '/members', '/settings/account']) {
			const html = await (await c.fetch(path, { headers: { accept: 'text/html' } })).text();
			expect(htmlTag(html), path).toContain('data-theme="dark"');
		}
		expect((await c.patch('/api/v1/me/preferences', { theme: 'purple' })).status).toBe(400);
	});

	it('saves with a plain form post, without JavaScript, and returns to the page', async () => {
		const c = await as('deacon');
		const res = await c.form('/settings/account?/theme', { theme: 'light', next: '/members' });
		expect(res.status).toBe(303);
		expect(res.headers.get('location')).toBe('/members');
		const html = await (await c.fetch('/members', { headers: { accept: 'text/html' } })).text();
		expect(htmlTag(html)).toContain('data-theme="light"');
		const bad = await c.form('/settings/account?/theme', { theme: 'sepia' });
		expect(bad.status).toBe(400);
		// Never redirects off the site.
		const away = await c.form('/settings/account?/theme', { theme: 'light', next: '//example.org/' });
		expect(away.headers.get('location')).toBe('/settings/account');
	});

	it('follows the device on the sign-in page', async () => {
		const html = await (await anon().fetch('/sign-in', { headers: { accept: 'text/html' } })).text();
		expect(htmlTag(html)).toContain('data-theme-pref="system"');
	});
});
