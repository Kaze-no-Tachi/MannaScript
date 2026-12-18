import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { as, anon } from '../helpers/session';
import { makeHousehold, makePerson, addEvent } from '../helpers/fixtures';

async function pdf(path: string, role: Parameters<typeof as>[0] = 'clerk') {
	const res = await (await as(role)).fetch(path);
	const buf = Buffer.from(await res.arrayBuffer());
	return { status: res.status, type: res.headers.get('content-type'), buf };
}

describe('PDFs', () => {
	it('renders the pictorial directory with photos', async () => {
		const h = await makeHousehold('Directory');
		const p = await makePerson({ householdId: h.id, householdRole: 'head' });
		await addEvent(p.id, 'received_statement', '2015-01-04');
		const img = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#1F4E79' } }).jpeg().toBuffer();
		await (await as('clerk')).upload(`/api/v1/households/${h.id}/photo`, 'photo', new Blob([new Uint8Array(img)], { type: 'image/jpeg' }), 'h.jpg');
		const r = await pdf('/api/v1/pdf/directory');
		expect(r.status, r.buf.toString().slice(0, 500)).toBe(200);
		expect(r.type).toBe('application/pdf');
		expect(r.buf.subarray(0, 5).toString()).toBe('%PDF-');
		expect(r.buf.length).toBeGreaterThan(20_000);
		expect(r.buf.toString('latin1')).toMatch(/LibreCaslonText/);
	});

	it('renders a letter of transfer from a dismissed-by-letter event only', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_letter', '2012-02-05', { church: 'Fictional Baptist Church' });
		const d = await addEvent(p.id, 'dismissed_letter', '2026-09-13', { church: 'Example Baptist Tabernacle, Sampleville', businessMeetingDate: '2026-09-09' });
		const r = await pdf(`/api/v1/pdf/letter-of-transfer/${d.body.id}`);
		expect(r.status, r.buf.toString().slice(0, 500)).toBe(200);
		expect(r.buf.subarray(0, 5).toString()).toBe('%PDF-');
		const recv = await (await as('clerk')).get(`/api/v1/people/${p.id}/membership-events`);
		const receivedId = recv.body.find((e: any) => e.type === 'received_letter').id;
		expect((await pdf(`/api/v1/pdf/letter-of-transfer/${receivedId}`)).status).toBe(400);
	});

	it('renders the clerk report', async () => {
		const r = await pdf('/api/v1/pdf/clerk-report?year=2026');
		expect(r.status, r.buf.toString().slice(0, 500)).toBe(200);
		expect(r.buf.subarray(0, 5).toString()).toBe('%PDF-');
	});

	it('refuses roles without member access', async () => {
		expect((await pdf('/api/v1/pdf/directory', 'counter')).status).toBe(403);
		expect((await anon().fetch('/api/v1/pdf/directory')).status).toBe(401);
	});
});
