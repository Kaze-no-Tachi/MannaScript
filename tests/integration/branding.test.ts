/** Church branding on printed pieces: settings, logo upload, fallback, statement reprints, audit, and who may change it. */
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { as, anon } from '../helpers/session';
import { q } from '../helpers/db';
import { pdfPages, pdfText } from '../helpers/pdfText';
import { mkdir, writeFile } from 'node:fs/promises';
import { systemActor } from '../../src/lib/server/actor';
import { makeHousehold } from '../helpers/fixtures';

const pngLogo = async () => sharp({ create: { width: 1600, height: 900, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: Buffer.from('<svg width="1200" height="600"><rect x="0" y="0" width="1200" height="600" fill="#1F4E79"/></svg>'), left: 200, top: 150 }]).png().toBuffer();

async function upload(c: Awaited<ReturnType<typeof as>>, bytes: Buffer, name: string, type: string) {
	return c.upload('/api/v1/settings/branding/logo', 'file', new Blob([new Uint8Array(bytes)], { type }), name);
}

afterAll(async () => {
	await (await import('../../src/lib/server/db')).closeDb();
	const admin = await as('administrator');
	await admin.patch('/api/v1/settings/church', { shortName: '', tagline: '', primaryColor: '', accentColor: '', serviceTimes: [] });
	await admin.del('/api/v1/settings/branding/logo');
	await admin.del('/api/v1/settings/branding/logo?for=paper');
});

describe('branding', () => {
	it('prints MannaScript branding when nothing is set, and the church name everywhere', async () => {
		const admin = await as('administrator');
		await admin.del('/api/v1/settings/branding/logo');
		await admin.patch('/api/v1/settings/church', { shortName: '', tagline: '', primaryColor: '', accentColor: '' });
		const r = await admin.fetch('/api/v1/settings/branding/sample');
		expect(r.status).toBe(200);
		const text = await pdfText(await r.arrayBuffer());
		expect(text).toContain('Print sample');
		expect(text).not.toMatch(/MannaScript/);
	});

	it('saves short name, tagline, contact block, service times and colors, with one audit row naming the fields', async () => {
		const admin = await as('administrator');
		const [{ n: before }] = await q(`select count(*)::int as n from audit_log where entity = 'setting' and entity_id = 'church'`);
		const r = await admin.patch('/api/v1/settings/church', { shortName: 'Example Baptist', tagline: 'Preaching the Word since 1952', email: 'office@example.org', website: 'example.org', state: 'IN', zip: '47700', serviceTimes: ['Sunday School 10:00 a.m.', 'Morning worship 11:00 a.m.'], primaryColor: '#7A1F1F', accentColor: '#B07A1F' });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		const rows = await q(`select meta from audit_log where entity = 'setting' and entity_id = 'church' order by at desc limit 1`);
		const [{ n: after }] = await q(`select count(*)::int as n from audit_log where entity = 'setting' and entity_id = 'church'`);
		expect(after - before).toBe(1);
		expect(rows[0].meta.fields).toEqual(expect.arrayContaining(['shortName', 'tagline', 'serviceTimes', 'primaryColor', 'accentColor']));
		expect((await admin.patch('/api/v1/settings/church', { primaryColor: 'red' })).status).toBe(400);
		// The logo is never set by the settings form.
		await admin.patch('/api/v1/settings/church', { logoKey: '00000000-0000-0000-0000-000000000000' });
		expect((await admin.get('/api/v1/settings/church')).body.logoKey).not.toBe('00000000-0000-0000-0000-000000000000');
		const sample = await pdfText(await (await admin.fetch('/api/v1/settings/branding/sample')).arrayBuffer());
		expect(sample).toContain('Preaching the Word since 1952');
		expect(sample).toContain('Sunday School 10:00 a.m.');
		expect(sample).toContain('office@example.org');
	});

	it('takes a PNG logo (trimmed, at most 1200px, with a 1-bit copy) and refuses an unsafe SVG', async () => {
		const admin = await as('administrator');
		const r = await upload(admin, await pngLogo(), 'logo.png', 'image/png');
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		const key = r.body.logoKey;
		expect(key).toMatch(/^[0-9a-f-]{36}$/);
		const print = await admin.fetch(`/api/v1/branding/logo/${key}?style=print`);
		const meta = await sharp(Buffer.from(await print.arrayBuffer())).metadata();
		expect(meta.width).toBe(1200); // trimmed to the drawing (1200 x 600), not the 1600 x 900 canvas
		expect(meta.height).toBe(600);
		const bw = await sharp(Buffer.from(await (await admin.fetch(`/api/v1/branding/logo/${key}?style=bw`)).arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
		const values = new Set<number>();
		for (let i = 0; i < bw.data.length; i += bw.info.channels) values.add(bw.data[i]);
		expect([...values].every((v) => v === 0 || v === 255)).toBe(true);

		const evil = await upload(admin, readFileSync('fixtures/branding/evil.svg'), 'logo.svg', 'image/svg+xml');
		expect(evil.status).toBe(400);
		expect(evil.body.error).toMatch(/PNG instead/);
		// Sneaking SVG in under a PNG name is still checked as SVG.
		expect((await upload(admin, readFileSync('fixtures/branding/evil.svg'), 'logo.png', 'image/png')).status).toBe(400);
		expect((await admin.get('/api/v1/settings/church')).body.logoKey).toBe(key);
		expect((await upload(admin, Buffer.alloc(2 * 1024 * 1024 + 10, 1), 'big.png', 'image/png')).status).toBe(413);
		const plain = await upload(admin, readFileSync('fixtures/branding/plain.svg'), 'logo.svg', 'image/svg+xml');
		expect(plain.status, JSON.stringify(plain.body)).toBe(200);
		const svg = await admin.fetch(`/api/v1/branding/logo/${plain.body.logoKey}?style=print`);
		expect(svg.headers.get('content-type')).toBe('image/svg+xml');
		expect(svg.headers.get('content-security-policy')).toContain("default-src 'none'");
	});

	it('serves the logo only to signed-in users, and puts it on the sign-in page', async () => {
		const admin = await as('administrator');
		const key = (await admin.get('/api/v1/settings/church')).body.logoKey;
		const a = anon();
		expect((await a.fetch(`/api/v1/branding/logo/${key}`)).status).toBe(401);
		const page = await (await a.fetch('/sign-in')).text();
		expect(page).toContain('data:image/png;base64,');
		expect((await (await as('counter')).fetch(`/api/v1/branding/logo/${key}`)).status).toBe(200);
	});

	it('only admin.settings changes branding', async () => {
		for (const role of ['pastor', 'clerk', 'treasurer', 'counter'] as const) {
			const c = await as(role);
			expect((await c.patch('/api/v1/settings/church', { tagline: 'x' })).status, role).toBe(403);
			expect((await upload(c, await pngLogo(), 'logo.png', 'image/png')).status, role).toBe(403);
			expect((await c.del('/api/v1/settings/branding/logo')).status, role).toBe(403);
			expect((await c.fetch('/api/v1/settings/branding/sample')).status, role).toBe(403);
		}
	});

	it('puts the logo, tagline, service times and pastor on the directory cover (rendered for the docs)', async () => {
		const admin = await as('administrator');
		await admin.patch('/api/v1/settings/church', { shortName: 'Example Baptist', tagline: 'Preaching Christ crucified', pastorName: 'Pastor Sample Shepherd', serviceTimes: ['Sunday School 10:00 a.m.', 'Morning worship 11:00 a.m.', 'Evening service 6:00 p.m.', 'Wednesday prayer meeting 7:00 p.m.'], primaryColor: '#7A1F1F', accentColor: '#9A6A12' });
		await upload(admin, readFileSync('fixtures/branding/plain.svg'), 'logo.svg', 'image/svg+xml');
		const r = await admin.fetch('/api/v1/pdf/directory');
		expect(r.status).toBe(200);
		const pages = await pdfPages(await r.arrayBuffer());
		expect(pages[0]).toContain('Preaching Christ crucified');
		expect(pages[0]).toContain('Wednesday prayer meeting 7:00 p.m.');
		expect(pages[0]).toContain('Pastor Sample Shepherd');
		expect(pages[1]).toContain('Example Baptist · Pictorial directory');
		expect(pages.join(' ')).not.toMatch(/MannaScript/);
		const { directoryPdf } = await import('../../src/lib/server/services/pdf');
		const png = await directoryPdf(systemActor(['people.view']), { pngPage: 1 });
		await mkdir('docs/screenshots/branding', { recursive: true });
		await writeFile('docs/screenshots/branding/directory-cover.png', png);
	});

	it('prints the logo for white paper, never a light logo, and the church name in its place', async () => {
		const admin = await as('administrator');
		const { printLogo } = await import('../../src/lib/server/services/branding');
		const { loadBrand } = await import('../../src/lib/server/email/brand');
		const church = async () => (await admin.get('/api/v1/settings/church')).body;
		await admin.del('/api/v1/settings/branding/logo?for=paper');
		// Only a light logo (white on see-through): nothing prints in its place but the church name.
		const light = await upload(admin, readFileSync('fixtures/branding/light.svg'), 'light.svg', 'image/svg+xml');
		expect(light.status).toBe(200);
		expect(await printLogo(await church())).toEqual({ key: null, nameInstead: true });
		expect((await loadBrand()).logo).toBeNull();
		const directory = await admin.fetch('/api/v1/pdf/directory');
		expect(directory.status).toBe(200);
		// A logo for white paper wins for print and email; the light one stays for dark backgrounds.
		const paper = await admin.upload('/api/v1/settings/branding/logo?for=paper', 'file', new Blob([new Uint8Array(readFileSync('fixtures/branding/plain.svg'))], { type: 'image/svg+xml' }), 'paper.svg');
		expect(paper.status).toBe(200);
		expect(paper.body.logoKey).toBe(light.body.logoKey);
		expect(await printLogo(await church())).toEqual({ key: paper.body.paperLogoKey, nameInstead: false });
		expect((await loadBrand()).logo).not.toBeNull();
		// The settings form can't set either logo.
		await admin.patch('/api/v1/settings/church', { paperLogoKey: '00000000-0000-0000-0000-000000000000' });
		expect((await church()).paperLogoKey).toBe(paper.body.paperLogoKey);
		// Without one, a dark logo prints as it is.
		await admin.del('/api/v1/settings/branding/logo?for=paper');
		const dark = await upload(admin, await pngLogo(), 'logo.png', 'image/png');
		expect(await printLogo(await church())).toEqual({ key: dark.body.logoKey, nameInstead: false });
		// Only administrators can change the logo for white paper.
		expect((await (await as('clerk')).del('/api/v1/settings/branding/logo?for=paper')).status).toBe(403);
	});

	it('reprints an issued statement byte for byte after the branding changes', async () => {
		const t = await as('treasurer');
		const fund = (await t.post('/api/v1/funds', { name: 'Branding reprint fund ' + Date.now() })).body.id;
		const h = await makeHousehold('Reprint');
		const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Reprint family' })).body.id;
		await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2016-03-06', 12500, 'check', 'import:csv')`, [unit, fund]);
		const r = await t.post(`/api/v1/giving-units/${unit}/statements`, { year: 2016 });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		const s = { id: r.body.statementId };
		const first = Buffer.from(await (await t.fetch(`/api/v1/statements/${s.id}/pdf`)).arrayBuffer());
		const admin = await as('administrator');
		await admin.patch('/api/v1/settings/church', { primaryColor: '#225522', tagline: 'A different tagline' });
		await upload(admin, readFileSync('fixtures/branding/plain.svg'), 'logo.svg', 'image/svg+xml');
		const again = Buffer.from(await (await t.fetch(`/api/v1/statements/${s.id}/pdf`)).arrayBuffer());
		expect(again.equals(first)).toBe(true);
	});
});
