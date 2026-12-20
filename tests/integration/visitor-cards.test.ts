/** Visitor cards: what prints for whom, what never prints, the QR code, the layouts and the audit row. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import { as, anon, userOf } from '../helpers/session';
import { q, maxAuditId, auditSince } from '../helpers/db';
import { makeHousehold, makePerson, personOf } from '../helpers/fixtures';
import { pdfPages, pdfText } from '../helpers/pdfText';
import { systemActor } from '../../src/lib/server/actor';

let person: string;
let spouse: string;
let visitorUserId: string;
const SECRET = 'Counseled about a private family matter';

beforeAll(async () => {
	const h = await makeHousehold('Cardwell', { notes: 'Gate code 1234. Dog in the yard, friendly. Prefers evening visits after six.', homePhone: '(812) 555-0142' });
	person = (await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Carter', lastName: 'Cardwell', nonMemberStatus: 'visitor', firstVisitDate: '2026-11-01', birthDate: '1980-05-01', mobilePhone: '(812) 555-0143' })).id;
	spouse = (await makePerson({ householdId: h.id, householdRole: 'spouse', firstName: 'Carla', lastName: 'Cardwell', nonMemberStatus: 'visitor', birthDate: '1982-06-01' })).id;
	const pastor = await as('pastor');
	await pastor.post(`/api/v1/people/${person}/pastoral-notes`, { body: SECRET });
	await q(`insert into spiritual_record (person_id, type, event_date) values ($1, 'salvation', '2026-11-15')`, [person]);
	const t = await as('treasurer');
	const fund = (await t.post('/api/v1/funds', { name: 'Card fund ' + Date.now() })).body.id;
	const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Cardwell giving' })).body.id;
	await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2026-11-08', 98765, 'check', 'import:csv')`, [unit, fund]);
	visitorUserId = (await q(`select id from "user" where email = $1`, [userOf('visitation').email]))[0].id;
	await pastor.patch(`/api/v1/people/${person}/follow-up`, { assignee: `person:${await personOf('visitation')}`, nextStep: 'Bring a Gospel of John', nextStepDue: '2026-12-20' });
});

afterAll(async () => {
	await (await import('../../src/lib/server/db')).closeDb();
});

const cards = async (role: Parameters<typeof as>[0], query: string) => {
	const r = await (await as(role)).fetch(`/api/v1/visitor-cards?${query}`);
	return { status: r.status, bytes: r.status === 200 ? await r.arrayBuffer() : null };
};

describe('visitor cards', () => {
	it('prints the front and back, with salvation only for spiritual.view, and never pastoral notes or giving', async () => {
		const pastor = await cards('pastor', `people=${person}&layout=card`);
		expect(pastor.status).toBe(200);
		const pages = await pdfPages(pastor.bytes!);
		expect(pages).toHaveLength(2);
		const [front, back] = pages;
		expect(front).toContain('Carter Cardwell');
		expect(front).toContain('Carla Cardwell');
		expect(front).toContain('100 Sample St');
		expect(front).toContain('(812) 555-0143');
		expect(front).toContain('First-time visitor');
		expect(front).toContain('Bring a Gospel of John');
		expect(front).toContain('November 1, 2026');
		expect(front).toContain('Gate code 1234');
		expect(front).toContain('Saved Nov 15, 2026');
		expect(back).toContain('Visit report');
		for (const k of ['Not home', 'Saved', 'Assurance', 'Prayed with', 'Asked for another visit']) expect(back).toContain(k);
		const all = pages.join(' ');
		expect(all).not.toContain(SECRET);
		expect(all).not.toMatch(/987\.65|98,765|\$987/);
		expect(all).not.toMatch(/MannaScript/);

		const team = await cards('visitation', `people=${person}`);
		expect(team.status).toBe(200);
		const text = await pdfText(team.bytes!);
		expect(text).toContain('Carter Cardwell');
		expect(text).not.toMatch(/Saved Nov|No salvation recorded|Not baptized/);
		expect(text).not.toContain(SECRET);
		expect(text).not.toMatch(/987\.65/);
	});

	it('puts only the Record a visit address in the QR code', async () => {
		// Vitest sets BASE_URL to "/" for its own use; the server gets the church's address.
		process.env.BASE_URL = 'https://church.example.org';
		const { visitUrl, qrSvg } = await import('../../src/lib/server/services/visitorCards');
		expect(visitUrl(person)).toBe(`https://church.example.org/visits/new?person=${person}`);
		const url = visitUrl(person);
		expect(url).toMatch(new RegExp(`^https?://[^/]+/visits/new\\?person=${person}$`));
		const code = QRCode.create(url, { errorCorrectionLevel: 'M' });
		const segs = code.segments.map((s: any) => (typeof s.data === 'string' ? s.data : Buffer.from(s.data).toString('utf8'))).join('');
		expect(segs).toBe(url);
		// The SVG drawn on the card is the code for exactly that text.
		expect(await qrSvg(url)).toBe(await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 0, color: { dark: '#000000', light: '#ffffff' } }));
	});

	it('prints four per sheet with mirrored backs, and remembers the choice', async () => {
		const sheet = await cards('pastor', `people=${person},${spouse}&layout=sheet`);
		expect(sheet.status).toBe(200);
		const pages = await pdfPages(sheet.bytes!);
		expect(pages).toHaveLength(2);
		expect(pages[0]).toContain('Carter Cardwell');
		expect(pages[1]).toContain('Visit report');
		const [u] = await q(`select card_layout from "user" where email = $1`, [userOf('pastor').email]);
		expect(u.card_layout).toBe('sheet');
		await cards('pastor', `people=${person}&layout=card`);
	});

	it('writes one audit row per print, naming everyone printed', async () => {
		const mark = await maxAuditId();
		await cards('clerk', `people=${person},${spouse}`);
		const rows = await auditSince(mark);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ action: 'pdf', entity: 'pdf', entity_id: 'visitor_cards' });
		expect(rows[0].meta.people.map((p: any) => p.id)).toEqual([person, spouse]);
	});

	it('needs people.view, or visitation.log for people assigned to the printer', async () => {
		expect((await cards('counter', `people=${person}`)).status).toBe(403);
		expect((await cards('teacher', `people=${person}`)).status).toBe(403);
		expect((await anon().fetch(`/api/v1/visitor-cards?people=${person}`)).status).toBe(401);
		const { cardData } = await import('../../src/lib/server/services/visitorCards');
		const onlyLog = { ...systemActor(['visitation.log']), userId: visitorUserId };
		expect((await cardData(onlyLog, [person]))[0].name).toBe('Carter Cardwell');
		await expect(cardData(onlyLog, [spouse])).rejects.toMatchObject({ status: 403 });
	});

	it('renders a card front and back for the docs', async () => {
		const { visitorCardsPdf } = await import('../../src/lib/server/services/pdf');
		const actor = { ...systemActor(['people.view', 'spiritual.view']), userId: visitorUserId };
		await mkdir('docs/screenshots/branding', { recursive: true });
		await writeFile('docs/screenshots/branding/visitor-card-front.png', (await visitorCardsPdf(actor, { people: person, layout: 'card' }, { pngPage: 1 })).pdf);
		await writeFile('docs/screenshots/branding/visitor-card-back.png', (await visitorCardsPdf(actor, { people: person, layout: 'card' }, { pngPage: 2 })).pdf);
		await writeFile('docs/screenshots/branding/visitor-cards-sheet-front.png', (await visitorCardsPdf(actor, { people: `${person},${spouse}`, layout: 'sheet' }, { pngPage: 1 })).pdf);
	});
});
