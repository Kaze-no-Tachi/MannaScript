/**
 * Visit sheets (replacing the 4 x 6 visitor cards): one stop per half-letter sheet, two to a letter page,
 * one side only. What prints for whom, what never prints, the QR code (a visit link that works without
 * signing in until the time chosen), and the audit row.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { as, anon, userOf } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { makeHousehold, makePerson, personOf } from '../helpers/fixtures';
import { pdfLinks, pdfPages, pdfText } from '../helpers/pdfText';
import { systemActor } from '../../src/lib/server/actor';

let person: string;
let spouse: string;
let visitorUserId: string;
const SECRET = 'Counseled about a private family matter';
const HOUSE_NOTE = 'Gate code 1234. Dog in the yard, friendly.';

beforeAll(async () => {
	const h = await makeHousehold('Sheetwell', { notes: HOUSE_NOTE, homePhone: '(812) 555-0142' });
	person = (await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Carter', lastName: 'Sheetwell', nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01', birthDate: '1980-05-01', mobilePhone: '(812) 555-0143' })).id;
	spouse = (await makePerson({ householdId: h.id, householdRole: 'spouse', firstName: 'Carla', lastName: 'Sheetwell', nonMemberStatus: 'visitor', birthDate: '1982-06-01' })).id;
	const pastor = await as('pastor');
	await pastor.post(`/api/v1/people/${person}/pastoral-notes`, { body: SECRET });
	await q(`insert into spiritual_record (person_id, type, event_date) values ($1, 'salvation', '2026-11-15')`, [person]);
	const t = await as('treasurer');
	const fund = (await t.post('/api/v1/funds', { name: 'Sheet fund ' + Date.now() })).body.id;
	const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Sheetwell giving' })).body.id;
	await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2026-11-08', 98765, 'check', 'import:csv')`, [unit, fund]);
	visitorUserId = userOf('visitation').id;
	await pastor.patch(`/api/v1/people/${person}/follow-up`, { assignee: `person:${await personOf('visitation')}`, nextStep: 'Bring a Gospel of John', nextStepDue: '2026-12-20' });
});

afterAll(async () => {
	await (await import('../../src/lib/server/db')).closeDb();
});

/** Print visit sheets (a POST: printing makes visit links). `query` is the form body as a query string. */
const sheets = async (role: Parameters<typeof as>[0], query: string, extra: Record<string, string> = {}) => {
	const s = await as(role);
	const body = { ...Object.fromEntries(new URLSearchParams(query)), ...extra };
	const r = await s.fetch('/api/v1/visit-sheets', { method: 'POST', headers: { 'content-type': 'application/json', origin: s.base }, body: JSON.stringify(body) });
	return { status: r.status, bytes: r.status === 200 ? await r.arrayBuffer() : null };
};
/** The PDF text with the parts that change from run to run taken out. */
const stable = (t: string) => t.replace(/\d{1,2}:\d{2}/g, 'HH:MM').replace(/Works until \w+day/g, 'Works until DAY');

describe('visit sheets', () => {
	it('one stop per half sheet, two per page, one side: the stop on top and the report below', async () => {
		const r = await sheets('pastor', `people=${person},${spouse}`);
		expect(r.status).toBe(200);
		const pages = await pdfPages(r.bytes!);
		expect(pages).toHaveLength(1);
		expect(pages[0].match(/Visit report/g)).toHaveLength(2);
		const three = await sheets('pastor', `people=${person},${spouse},${person}`);
		expect(await pdfPages(three.bytes!)).toHaveLength(2);
	});

	it('snapshot of the text with spiritual.view (pastor): salvation shows; never notes, pastoral notes or giving', async () => {
		const r = await sheets('pastor', `people=${person}`);
		const text = await pdfText(r.bytes!);
		for (const s of ['Carter Sheetwell', 'Carla', '100 Sample St', '(812) 555-0143', 'First-time visitor', 'Bring a Gospel of John', 'Saved Nov 15, 2026', 'Visit report', 'Not home', 'Prayed with']) expect(text).toContain(s);
		expect(text).not.toContain(SECRET);
		expect(text).not.toContain('Gate code');
		expect(text).not.toMatch(/987\.65|98,765|\$987/);
		expect(stable(text)).toMatchSnapshot();
	});

	it('snapshot of the text without spiritual.view (visitation team): no salvation or baptism', async () => {
		const r = await sheets('visitation', `people=${person}`);
		expect(r.status).toBe(200);
		const text = await pdfText(r.bytes!);
		expect(text).toContain('Carter Sheetwell');
		expect(text).not.toMatch(/Saved Nov|No salvation recorded|Not baptized|Baptized/);
		expect(text).not.toContain(SECRET);
		expect(text).not.toContain('Gate code');
		expect(stable(text)).toMatchSnapshot();
	});

	it('every QR code is a visit link: one per assignee, reused on a reprint, and a worker-less one for unassigned stops', async () => {
		const unassigned = (await makePerson({ firstName: 'Ulla', lastName: 'Sheetwell', nonMemberStatus: 'visitor' })).id;
		const first = await sheets('pastor', `people=${person},${unassigned}`);
		expect(first.status).toBe(200);
		const links = await pdfLinks(first.bytes!);
		expect(links).toHaveLength(2);
		for (const l of links) expect(l).toMatch(/\/v\/[A-Za-z0-9_-]{40,}$/);
		expect(links[0]).not.toBe(links[1]);
		expect(await pdfText(first.bytes!)).toMatch(/Works until/);
		// Printing again reuses the same links.
		expect(await pdfLinks((await sheets('pastor', `people=${person},${unassigned}`)).bytes!)).toEqual(links);
		const rows = await q<{ worker_person_id: string | null; source: string }>(`select worker_person_id, source from visit_link where $1 = any(person_ids) or $2 = any(person_ids)`, [person, unassigned]);
		expect(rows.filter((r) => r.source === 'print')).toHaveLength(2);
		expect(rows.some((r) => r.worker_person_id === null)).toBe(true);
		// The links open signed out and show the stop.
		const page = await anon().fetch(new URL(links[0]).pathname);
		expect(page.status).toBe(200);
		expect(await page.text()).toContain('Carter Sheetwell');
	});

	it('QR codes work for at most 7 days, and not in the past', async () => {
		expect((await sheets('pastor', `people=${person}`, { expiresAt: new Date(Date.now() + 8 * 86_400_000).toISOString() })).status).toBe(400);
		expect((await sheets('pastor', `people=${person}`, { expiresAt: new Date(Date.now() - 60_000).toISOString() })).status).toBe(400);
	});

	it('a report from a link for unassigned stops asks for a name and waits for approval', async () => {
		const loner = (await makePerson({ firstName: 'Lonnie', lastName: 'Sheetwell', nonMemberStatus: 'visitor' })).id;
		const [url] = await pdfLinks((await sheets('pastor', `people=${loner}`)).bytes!);
		const token = url.split('/v/')[1];
		const { submitLinkReport, listVisitReports } = await import('../../src/lib/server/services/visitLinks');
		await expect(submitLinkReport(token, { personId: loner, outcomes: ['not_home'] }, null)).rejects.toMatchObject({ status: 400 });
		await submitLinkReport(token, { personId: loner, outcomes: ['not_home'], reporterName: 'Wanda Walker' }, null);
		const pending = await listVisitReports(systemActor(['visitation.log']));
		expect(pending.find((r) => r.personId === loner)).toMatchObject({ worker: 'Wanda Walker', status: 'pending' });
	});

	it('writes one audit row per print, naming everyone printed', async () => {
		const mark = await maxAuditId();
		await sheets('clerk', `people=${person},${spouse}`);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'pdf', entity: 'pdf', entity_id: 'visit_sheets' });
		expect(rows[0].meta.people.map((p: any) => p.id)).toEqual([person, spouse]);
	});

	it('needs visitation.log (printing makes links), limited to their own stops without people.view', async () => {
		expect((await sheets('counter', `people=${person}`)).status).toBe(403);
		expect((await sheets('teacher', `people=${person}`)).status).toBe(403);
		expect((await sheets('deacon', `people=${person}`)).status).toBe(403);
		expect((await anon().fetch('/api/v1/visit-sheets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ people: person }) })).status).toBe(401);
		expect((await (await as('pastor')).fetch(`/api/v1/visit-sheets?people=${person}`)).status).toBe(405);
		const { stopData } = await import('../../src/lib/server/services/visitSheets');
		const onlyLog = { ...systemActor(['visitation.log']), userId: visitorUserId };
		expect((await stopData(onlyLog, [person]))[0].name).toBe('Carter Sheetwell');
		await expect(stopData(onlyLog, [spouse])).rejects.toMatchObject({ status: 403 });
	});

	it('the 4 by 6 cards are gone', async () => {
		expect((await (await as('pastor')).fetch(`/api/v1/visitor-cards?people=${person}`)).status).toBe(404);
		expect(await q(`select 1 from information_schema.columns where table_name = 'user' and column_name = 'card_layout'`)).toEqual([]);
	});

	it('printed with a new visit link, the QR code opens that link', async () => {
		const worker = (await makePerson({ firstName: 'Linkworker', visitationWorker: true })).id;
		await (await as('pastor')).patch(`/api/v1/people/${spouse}/follow-up`, { assignee: `person:${worker}` });
		const v = await as('visitation');
		const link = (await v.post('/api/v1/visit-links', { workerPersonId: worker, personIds: [spouse] })).body;
		const r = await v.fetch('/api/v1/visit-sheets', { method: 'POST', headers: { 'content-type': 'application/json', origin: v.base }, body: JSON.stringify({ linkId: link.id, url: link.url }) });
		expect(r.status).toBe(200);
		const text = await pdfText(await r.arrayBuffer());
		expect(text).toContain('Carla Sheetwell');
		expect(text).toContain('Scan to report this visit');
		expect(await pdfLinks(await (await v.fetch('/api/v1/visit-sheets', { method: 'POST', headers: { 'content-type': 'application/json', origin: v.base }, body: JSON.stringify({ linkId: link.id, url: link.url }) })).arrayBuffer())).toEqual([link.url]);
		const bad = await v.fetch('/api/v1/visit-sheets', { method: 'POST', headers: { 'content-type': 'application/json', origin: v.base }, body: JSON.stringify({ linkId: link.id, url: link.url.replace(/.$/, (c: string) => (c === 'A' ? 'B' : 'A')) }) });
		expect(bad.status).toBe(400);
	});

	it('renders the sheet for the docs', async () => {
		const { visitSheetsPdf } = await import('../../src/lib/server/services/pdf');
		const actor = { ...systemActor(['people.view', 'spiritual.view', 'visitation.log']), userId: visitorUserId };
		await mkdir('docs/screenshots/visitation', { recursive: true });
		await writeFile('docs/screenshots/visitation/visit-sheet.png', (await visitSheetsPdf(actor, { people: `${person},${spouse}` }, { pngPage: 1 })).pdf);
	});
});
