/**
 * Planned features in the menu (coming-soon.md): /soon/<slug> pages, the all-Soon group landing pages,
 * and the church setting that hides them (then everything is the normal 404).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { as } from '../helpers/session';

const page = async (role: Parameters<typeof as>[0], path: string) => {
	const r = await (await as(role)).fetch(path, { headers: { accept: 'text/html' } });
	return { status: r.status, html: await r.text() };
};

afterAll(async () => {
	await (await as('administrator')).patch('/api/v1/settings/church', { showSoon: true });
	await (await import('../../src/lib/server/db')).closeDb();
});

describe('coming soon', () => {
	it('a Soon page shows the name, "Coming soon" and the summary, and the menu marks the link', async () => {
		const r = await page('pastor', '/soon/events');
		expect(r.status).toBe(200);
		expect(r.html).toContain('Events');
		expect(r.html).toContain('Coming soon');
		expect(r.html).toContain('Events can publish to the church website through Tentmaker.');
		expect(r.html).toContain('Back to the dashboard');
		expect(r.html).not.toMatch(/<form[^>]*action="\/soon|notify me/i);
		// The sidebar link to it carries the Soon pill and the screen-reader words.
		expect(r.html).toMatch(/href="\/soon\/events"[^>]*aria-label="Events, coming soon"[^>]*>[\s\S]*?Events[\s\S]*?Soon/);
	});

	it('is the normal 404 for an unknown slug or a user who could not see the item', async () => {
		expect((await page('pastor', '/soon/nothing-here')).status).toBe(404);
		expect((await page('pastor', '/soon/portal')).status).toBe(404);
		expect((await page('administrator', '/soon/portal')).status).toBe(200);
		expect((await page('counter', '/soon/events')).status).toBe(404);
		expect((await page('teacher', '/soon/events')).status).toBe(404);
	});

	it('a shipped feature\'s old address goes to the real page', async () => {
		const r = await (await as('pastor')).fetch('/soon/attendance', { headers: { accept: 'text/html' }, redirect: 'manual' });
		expect(r.status).toBe(308);
		expect(r.headers.get('location')).toBe('/attendance');
	});

	it('landing pages list Soon items in their own Coming soon section', async () => {
		const r = await page('pastor', '/services');
		expect(r.status).toBe(200);
		expect(r.html).toContain('Coming soon');
		expect(r.html).toContain('Check-in');
		expect((await page('pastor', '/messages')).html).toContain('Email and text');
	});

	it('the church setting hides every Soon link, and /soon pages become the normal 404', async () => {
		const admin = await as('administrator');
		expect((await admin.get('/api/v1/settings/church')).body.showSoon).toBe(true);
		expect((await (await as('pastor')).patch('/api/v1/settings/church', { showSoon: false })).status).toBe(403);
		expect((await admin.patch('/api/v1/settings/church', { showSoon: false })).status).toBe(200);
		try {
			const dash = await page('pastor', '/reports');
			expect(dash.html).not.toContain('/soon/');
			expect(dash.html).not.toContain('>Events<');
			expect((await page('pastor', '/soon/events')).status).toBe(404);
			// Services and events still has its real pages.
			expect((await page('pastor', '/services')).status).toBe(200);
			expect((await page('pastor', '/messages')).status).toBe(404);
		} finally {
			await admin.patch('/api/v1/settings/church', { showSoon: true });
		}
		expect((await page('pastor', '/soon/events')).status).toBe(200);
	});
});
