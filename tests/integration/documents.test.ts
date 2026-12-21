/**
 * Documents (documents.md): uploads on people and households, who may open each visibility, every open
 * and download audited, delete with a reason and the purge 30 days later; letters kept as PDFs (one per
 * household for a batch, the very PDF that was printed for one letter), rebuilt from the log's snapshot
 * when the kept PDF is gone; the letter of transfer kept once; custom reports count, never open.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { as } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { addEvent, fake, makeHousehold, makePerson } from '../helpers/fixtures';
import { pdfText } from '../helpers/pdfText';
import type { Client } from '../helpers/client';

const filePath = (key: string) => path.join(process.env.DATA_DIR!, 'files', ...key.split('/'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const plainPdf = (note = 'Sample') => Buffer.from(`%PDF-1.4\n% ${note}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`, 'latin1');
const blob = (b: Buffer, type = 'application/pdf') => new Blob([new Uint8Array(b)], { type });

async function upload(c: Client, url: string, file: Buffer, name: string, fields: Record<string, string> = {}) {
	return c.upload(url, 'file', blob(file), name, { category: 'Form', ...fields });
}

const tpl = {} as Record<'first_visit' | 'missed_you' | 'invited' | 'plain', string>;

beforeAll(async () => {
	for (const r of await q<{ id: string; kind: keyof typeof tpl }>(`select id, kind from letter_template where kind is not null`)) tpl[r.kind] = r.id;
});

describe('uploading, opening and deleting', () => {
	let person: string;
	let household: string;

	beforeAll(async () => {
		const h = await makeHousehold(fake('Docs'));
		household = h.id;
		person = (await makePerson({ firstName: 'Dinah', lastName: fake('Docs'), householdId: h.id, householdRole: 'head' })).id;
	});

	it('adds a PDF to a person: stored under a random key with its hash, listed, and audited', async () => {
		const clerk = await as('clerk');
		const bytes = plainPdf('certificate');
		const mark = await maxAuditId();
		const r = await upload(clerk, `/api/v1/people/${person}/documents`, bytes, 'Baptism_certificate.pdf', { category: 'Certificate' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body).toMatchObject({ title: 'Baptism certificate', category: 'Certificate', fileName: 'Baptism_certificate.pdf', contentType: 'application/pdf', visibility: 'people', source: 'upload', size: bytes.length });
		const row = await one(`select storage_key, sha256, uploaded_by_name from document where id = $1`, [r.body.id]);
		expect(row.storage_key).toMatch(/^documents\/[0-9a-f-]{36}$/);
		expect(row.storage_key).not.toContain('Baptism');
		expect(row.sha256).toBe(sha(bytes));
		expect(readFileSync(filePath(row.storage_key)).equals(bytes)).toBe(true);
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['create document']);
		expect(rows[0].meta).toMatchObject({ title: 'Baptism certificate', category: 'Certificate', personId: person });

		// Listed for anyone with people.view, newest first; the household's documents show on the person too.
		await upload(clerk, `/api/v1/households/${household}/documents`, plainPdf('household'), 'Family form.pdf');
		const list = (await (await as('deacon')).get(`/api/v1/people/${person}/documents`)).body as { title: string; householdId: string | null }[];
		expect(list.map((d) => d.title)).toEqual(['Family form', 'Baptism certificate']);
		expect((await (await as('deacon')).get(`/api/v1/households/${household}/documents`)).body.map((d: { title: string }) => d.title)).toEqual(['Family form']);
	});

	it('streams a file only after the check, with safe headers, and audits every open and download', async () => {
		const clerk = await as('clerk');
		const bytes = plainPdf('open me');
		const d = (await upload(clerk, `/api/v1/people/${person}/documents`, bytes, 'Open me.pdf')).body;
		const deacon = await as('deacon');
		let mark = await maxAuditId();
		const open = await deacon.fetch(`/api/v1/documents/${d.id}/file`);
		expect(open.status).toBe(200);
		expect(Buffer.from(await open.arrayBuffer()).equals(bytes)).toBe(true);
		expect(open.headers.get('content-type')).toBe('application/pdf');
		expect(open.headers.get('content-disposition')).toMatch(/^inline; filename="Open me.pdf"/);
		expect(open.headers.get('x-content-type-options')).toBe('nosniff');
		expect(open.headers.get('content-security-policy')).toContain('sandbox');
		expect(open.headers.get('content-security-policy')).toContain("default-src 'none'");
		expect(open.headers.get('cache-control')).toBe('private, no-store');
		let rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity} ${x.entity_id}`)).toEqual([`open document ${d.id}`]);

		mark = await maxAuditId();
		const dl = await deacon.fetch(`/api/v1/documents/${d.id}/file?download=1`);
		expect(dl.headers.get('content-disposition')).toMatch(/^attachment;/);
		await dl.arrayBuffer();
		rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['export document']);
		expect(rows[0].meta).toMatchObject({ download: true });

		// Signed out, or a teacher (only their class), gets nothing.
		const { anon } = await import('../helpers/session');
		expect((await anon().fetch(`/api/v1/documents/${d.id}/file`)).status).toBe(401);
		expect((await (await as('teacher')).fetch(`/api/v1/documents/${d.id}/file`)).status).toBe(403);
		expect((await (await as('teacher')).get(`/api/v1/people/${person}/documents`)).status).toBe(403);
	});

	it('keeps Leaders and Pastor only documents from roles that may not open them', async () => {
		const clerk = await as('clerk');
		const leaders = (await upload(clerk, `/api/v1/people/${person}/documents`, plainPdf('leaders'), 'Committee letter.pdf', { visibility: 'leaders', category: 'Correspondence' })).body;
		expect(leaders.visibility).toBe('leaders');
		// The deacon is a leader; the visitation team (a member-level role) is not.
		expect((await (await as('deacon')).fetch(`/api/v1/documents/${leaders.id}/file`)).status).toBe(200);
		const team = await as('visitation');
		expect((await team.fetch(`/api/v1/documents/${leaders.id}/file`)).status).toBe(403);
		expect(((await team.get(`/api/v1/people/${person}/documents`)).body as { id: string }[]).map((d) => d.id)).not.toContain(leaders.id);

		// The clerk can't file a Pastor only document; the pastor can, and only the pastor sees it.
		const refused = await upload(clerk, `/api/v1/people/${person}/documents`, plainPdf('pastor'), 'Counsel.pdf', { visibility: 'pastor' });
		expect(refused.status).toBe(403);
		const mark = await maxAuditId();
		const pastorOnly = (await upload(await as('pastor'), `/api/v1/people/${person}/documents`, plainPdf('pastor'), 'Counsel.pdf', { visibility: 'pastor', title: 'Counseling notes' })).body;
		expect(pastorOnly.visibility).toBe('pastor');
		// Its title stays out of the audit log, which administrators read.
		const rows = await auditSince(mark);
		expect(JSON.stringify(rows)).not.toContain('Counseling notes');
		for (const role of ['administrator', 'clerk', 'deacon'] as const) {
			const c = await as(role);
			expect((await c.fetch(`/api/v1/documents/${pastorOnly.id}/file`)).status, role).toBe(403);
			expect(((await c.get(`/api/v1/people/${person}/documents`)).body as { id: string }[]).map((d) => d.id), role).not.toContain(pastorOnly.id);
		}
		expect((await (await as('pastor')).fetch(`/api/v1/documents/${pastorOnly.id}/file`)).status).toBe(200);
		// Adding needs people.edit: the deacon and the treasurer can't.
		expect((await upload(await as('deacon'), `/api/v1/people/${person}/documents`, plainPdf(), 'x.pdf')).status).toBe(403);
		expect((await upload(await as('treasurer'), `/api/v1/people/${person}/documents`, plainPdf(), 'x.pdf')).status).toBe(403);
	});

	it('refuses a program named .pdf and a PDF with JavaScript, with plain messages, and keeps nothing', async () => {
		const clerk = await as('clerk');
		const before = (await one(`select count(*)::int as n from document`)).n;
		const exe = Buffer.concat([Buffer.from('MZ\x90\x00', 'latin1'), Buffer.alloc(300)]);
		const r1 = await upload(clerk, `/api/v1/people/${person}/documents`, exe, 'Form.pdf');
		expect(r1.status).toBe(400);
		expect(r1.body.error).toBe('Form.pdf is not a PDF, JPEG, PNG or HEIC file. Only those can be added.');
		const js = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(app.alert(1))>>>>endobj\n%%EOF\n', 'latin1');
		const r2 = await upload(clerk, `/api/v1/people/${person}/documents`, js, 'Signed form.pdf');
		expect(r2.status).toBe(400);
		expect(r2.body.error).toContain('it contains JavaScript');
		expect((await one(`select count(*)::int as n from document`)).n).toBe(before);
	});

	it('turns a phone photo (HEIC) into a JPEG and strips a JPEG of its location', async () => {
		const clerk = await as('clerk');
		const heic = readFileSync('tests/fixtures/documents/sample.heic');
		const r = await clerk.upload(`/api/v1/people/${person}/documents`, 'file', blob(heic, 'image/heic'), 'IMG_0007.HEIC', { category: 'Form' });
		expect(r.status, JSON.stringify(r.body)).toBe(201);
		expect(r.body).toMatchObject({ contentType: 'image/jpeg', fileName: 'IMG_0007.jpg' });
		const gps = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#eee' } })
			.withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '38/1 0/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '87/1 0/1 0/1' } })
			.jpeg()
			.toBuffer();
		const j = await clerk.upload(`/api/v1/people/${person}/documents`, 'file', blob(gps, 'image/jpeg'), 'card.jpg', { category: 'Form' });
		const served = Buffer.from(await (await clerk.fetch(`/api/v1/documents/${j.body.id}/file`)).arrayBuffer());
		expect((await sharp(served).metadata()).exif).toBeUndefined();
	});

	it('changes the title and visibility, and deletes with a reason; the file is purged 30 days later', async () => {
		const clerk = await as('clerk');
		const d = (await upload(clerk, `/api/v1/people/${person}/documents`, plainPdf('delete me'), 'Old form.pdf')).body;
		const ch = await clerk.patch(`/api/v1/documents/${d.id}`, { title: 'Old form (signed)', visibility: 'leaders' });
		expect(ch.status).toBe(200);
		expect(ch.body).toMatchObject({ title: 'Old form (signed)', visibility: 'leaders' });
		expect((await (await as('deacon')).patch(`/api/v1/documents/${d.id}`, { title: 'x' })).status).toBe(403);

		const noReason = await clerk.fetch(`/api/v1/documents/${d.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' });
		expect(noReason.status).toBe(400);
		const del = await clerk.fetch(`/api/v1/documents/${d.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Replaced by the signed copy' }) });
		expect(del.status).toBe(200);
		expect(((await clerk.get(`/api/v1/people/${person}/documents`)).body as { id: string }[]).map((x) => x.id)).not.toContain(d.id);
		expect((await clerk.fetch(`/api/v1/documents/${d.id}/file`)).status).toBe(404);
		const row = await one(`select storage_key, delete_reason, deleted_by from document where id = $1`, [d.id]);
		expect(row.delete_reason).toBe('Replaced by the signed copy');
		// The file stays for 30 days.
		expect(existsSync(filePath(row.storage_key))).toBe(true);

		const { purgeDeletedDocuments } = await import('#lib/server/services/documents');
		await purgeDeletedDocuments();
		expect(existsSync(filePath(row.storage_key))).toBe(true);
		await q(`update document set deleted_at = now() - interval '31 days' where id = $1`, [d.id]);
		const mark = await maxAuditId();
		const r = await purgeDeletedDocuments();
		expect(r.purged).toBeGreaterThanOrEqual(1);
		expect(existsSync(filePath(row.storage_key))).toBe(false);
		expect((await one(`select purged_at is not null as purged from document where id = $1`, [d.id])).purged).toBe(true);
		const rows = (await auditSince(mark)).filter((x) => x.entity_id === d.id);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'delete', entity: 'document', meta: expect.objectContaining({ purged: true }) });
	});

	it('the categories are the church’s list in Settings', async () => {
		const admin = await as('administrator');
		const before = (await admin.get('/api/v1/settings/documents')).body;
		expect(before.categories).toEqual(['Letter', 'Certificate', 'Form', 'Correspondence', 'Other']);
		expect((await admin.put('/api/v1/settings/documents', { categories: [] })).status).toBe(400);
		expect((await (await as('clerk')).put('/api/v1/settings/documents', { categories: ['x'] })).status).toBe(403);
		const r = await admin.put('/api/v1/settings/documents', { categories: ['Letter', 'Certificate', 'Form', 'Correspondence', 'Other', 'Wedding'] });
		expect(r.body.categories).toContain('Wedding');
		await admin.put('/api/v1/settings/documents', before);
	});
});

describe('letters kept as documents', () => {
	it('one letter keeps the very PDF that was printed, on the person, and printing again opens it', async () => {
		const clerk = await as('clerk');
		const h = await makeHousehold(fake('Kept'));
		const p = (await makePerson({ firstName: 'Keturah', lastName: fake('Kept'), householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor', firstVisitDate: '2026-12-14' })).id;
		const b = await clerk.post('/api/v1/letters/batches', { templateId: tpl.first_visit, personIds: [p], per: 'person' });
		const res = await clerk.fetch(b.body.pdfUrl);
		const printed = Buffer.from(await res.arrayBuffer());
		const log = await one(`select id, merged from letter_log where batch_id = $1`, [b.body.id]);
		const doc = await one(`select * from document where letter_log_id = $1`, [log.id]);
		expect(doc).toMatchObject({ person_id: p, household_id: null, source: 'letter', category: 'Letter', visibility: 'people', content_type: 'application/pdf' });
		expect(doc.title).toMatch(/^First-time visitor letter, [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
		expect(doc.sha256).toBe(sha(printed));
		// Printing again from the Letters line opens the kept file, byte for byte.
		const again = Buffer.from(await (await clerk.fetch(`/api/v1/letters/log/${log.id}/pdf`)).arrayBuffer());
		expect(again.equals(printed)).toBe(true);
		// It shows in Documents, and on the Letters line as "Open the letter".
		const list = (await clerk.get(`/api/v1/people/${p}/documents`)).body as { id: string; source: string }[];
		expect(list).toEqual([expect.objectContaining({ id: doc.id, source: 'letter' })]);
		expect(await (await clerk.fetch(`/members/${p}`)).text()).toContain(`/api/v1/documents/${doc.id}/file`);

		// The snapshot: what the letter was made with, so it can be rebuilt even after the person changes.
		expect(log.merged).toMatchObject({ addressee: expect.stringContaining('Keturah'), greeting: 'Dear Keturah,', address: ['100 Sample St', 'Sampletown, IN 47700'] });
		expect(log.merged.values.first_visit_date).toBe('December 14, 2026');
	});

	it('rebuilds a letter from its snapshot when the kept PDF is gone, exactly as sent, and keeps it again', async () => {
		const clerk = await as('clerk');
		const h = await makeHousehold(fake('Moved'), { address1: '7 Old Road' });
		const last = fake('Moved');
		const p = (await makePerson({ firstName: 'Moriah', lastName: last, householdId: h.id, householdRole: 'head' })).id;
		const b = await clerk.post('/api/v1/letters/batches', { templateId: tpl.missed_you, personIds: [p], per: 'person', note: 'We think of you often.' });
		await (await clerk.fetch(b.body.pdfUrl)).arrayBuffer();
		const log = await one(`select id from letter_log where batch_id = $1`, [b.body.id]);
		const kept = await one(`select id from document where letter_log_id = $1`, [log.id]);
		// They move and change their name; the kept PDF is deleted.
		await clerk.patch(`/api/v1/households/${h.id}`, { address1: '9 New Lane' });
		await clerk.patch(`/api/v1/people/${p}`, { firstName: 'Mara' });
		await clerk.fetch(`/api/v1/documents/${kept.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Test' }) });

		const res = await clerk.fetch(`/api/v1/letters/log/${log.id}/pdf`);
		expect(res.status).toBe(200);
		const text = await pdfText(Buffer.from(await res.arrayBuffer()));
		expect(text).toContain('7 Old Road');
		expect(text).toContain('Dear Moriah,');
		expect(text).not.toContain('9 New Lane');
		expect(text).toContain('We think of you often.');
		// The rebuilt PDF is kept from now on.
		const rebuilt = await q(`select id from document where letter_log_id = $1 and deleted_at is null`, [log.id]);
		expect(rebuilt).toHaveLength(1);
	});

	it('a batch to three households keeps one PDF on each household, never the batch PDF', async () => {
		const clerk = await as('clerk');
		const surname = fake('Batch');
		const hs = [];
		for (const [i, zip] of ['47711', '47712', '47713'].entries()) {
			const h = await makeHousehold(`${surname} ${i}`, { postalCode: zip });
			await makePerson({ firstName: ['Abel', 'Boaz', 'Caleb'][i], lastName: surname, householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor' });
			await makePerson({ firstName: ['Adah', 'Bethany', 'Claudia'][i], lastName: surname, householdId: h.id, householdRole: 'spouse', nonMemberStatus: 'visitor' });
			hs.push(h.id);
		}
		const ids = (await q(`select id from person where last_name = $1`, [surname])).map((r) => r.id);
		const b = await clerk.post('/api/v1/letters/batches', { templateId: tpl.invited, personIds: ids, event: { name: 'Homecoming', date: 'Sunday, May 3', time: '10:30 a.m.', place: 'the church' }, source: 'members' });
		expect(b.body.letters).toBe(3);
		const res = await clerk.fetch(b.body.pdfUrl);
		expect(res.status).toBe(200);
		const docs = await q(`select d.household_id, d.person_id, d.title, d.sha256 from document d join letter_log l on l.id = d.letter_log_id where l.batch_id = $1 order by d.household_id`, [b.body.id]);
		expect(docs).toHaveLength(3);
		expect(docs.map((d) => d.household_id).sort()).toEqual([...hs].sort());
		for (const d of docs) {
			expect(d.person_id).toBeNull();
			expect(d.title).toMatch(/^You're invited letter, /);
		}
		// Each is that household's own letter, not the three-letter batch.
		const batchSha = sha(Buffer.from(await res.arrayBuffer()));
		expect(docs.map((d) => d.sha256)).not.toContain(batchSha);
		const one0 = (await (await as('deacon')).get(`/api/v1/households/${hs[0]}/documents`)).body;
		expect(one0).toHaveLength(1);
		const text = await pdfText(Buffer.from(await (await clerk.fetch(`/api/v1/documents/${one0[0].id}/file`)).arrayBuffer()));
		expect(text).toContain('Dear Abel and Adah,');
		expect(text).not.toContain('Boaz');
		// Opening the batch PDF again keeps nothing more.
		await (await clerk.fetch(b.body.pdfUrl)).arrayBuffer();
		expect((await q(`select d.id from document d join letter_log l on l.id = d.letter_log_id where l.batch_id = $1`, [b.body.id])).length).toBe(3);
	});

	it('keeps the letter of transfer the first time it is printed, once', async () => {
		const clerk = await as('clerk');
		const p = (await makePerson({ firstName: 'Tobias', lastName: fake('Transfer') })).id;
		expect((await addEvent(p, 'received_statement', '2020-01-05')).status).toBe(201);
		const ev = await addEvent(p, 'dismissed_letter', '2026-11-01', { church: 'Sample Valley Baptist Church' });
		expect(ev.status, JSON.stringify(ev.body)).toBe(201);
		for (let i = 0; i < 2; i++) expect((await clerk.fetch(`/api/v1/pdf/letter-of-transfer/${ev.body.id}`)).status).toBe(200);
		const docs = await q(`select title, source, category from document where person_id = $1`, [p]);
		expect(docs).toEqual([{ title: 'Letter of transfer to Sample Valley Baptist Church, Nov 1, 2026', source: 'letter_of_transfer', category: 'Letter' }]);
	});
});

describe('custom reports count documents, never open them', () => {
	it('shows the People documents by category, leaving out Leaders and Pastor only ones', async () => {
		const clerk = await as('clerk');
		const last = fake('Counted');
		const p = (await makePerson({ firstName: 'Cora', lastName: last })).id;
		for (const [cat, vis] of [['Form', 'people'], ['Form', 'people'], ['Certificate', 'people'], ['Form', 'leaders']]) {
			expect((await upload(clerk, `/api/v1/people/${p}/documents`, plainPdf(cat), `${cat}.pdf`, { category: cat, visibility: vis })).status).toBe(201);
		}
		const r = await (await as('pastor')).post('/api/v1/reports/custom/preview', { subject: 'people', filters: { q: last }, columns: ['name', 'documents', 'documentCategories'] });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body.rows).toEqual([expect.objectContaining({ documents: 3, documentCategories: 'Certificate 1, Form 2' })]);
		expect(JSON.stringify(r.body)).not.toContain('/api/v1/documents/');
	});
});
