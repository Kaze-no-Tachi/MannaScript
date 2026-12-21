/**
 * Letters (letters.md): a batch from a saved list makes one PDF with one letter per household, in ZIP
 * order; people without an address are left out and reported; letters are logged once, when the PDF is
 * made, and count as a contact for follow-up; an edited one-off keeps its final text and prints again
 * exactly; the email path attaches the PDF; templates keep their history and reject unknown fields.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { as } from '../helpers/session';
import { one, q } from '../helpers/db';
import { fake, makeHousehold, makePerson } from '../helpers/fixtures';
import { pdfPages, pdfText } from '../helpers/pdfText';

const MAIL_DIR = process.env.MAIL_CAPTURE_DIR ?? '/tmp/ms-mail';
const tpl = {} as Record<'first_visit' | 'missed_you' | 'invited' | 'plain', string>;
let savedEmail: unknown = null;

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function pdf(c: Awaited<ReturnType<typeof as>>, url: string) {
	const res = await c.fetch(url);
	expect(res.status, url).toBe(200);
	expect(res.headers.get('content-type')).toBe('application/pdf');
	return Buffer.from(await res.arrayBuffer());
}

beforeAll(async () => {
	for (const r of await q<{ id: string; kind: keyof typeof tpl }>(`select id, kind from letter_template where kind is not null`)) tpl[r.kind] = r.id;
	savedEmail = (await one(`select value from setting where key = 'email'`))?.value ?? null;
});

afterAll(async () => {
	if (savedEmail === null) await q(`delete from setting where key = 'email'`);
	else await q(`update setting set value = $1::jsonb where key = 'email'`, [JSON.stringify(savedEmail)]);
});

describe('starting templates and the template editor', () => {
	it('has the four starting templates, and Plain letter cannot be deleted', async () => {
		const pastor = await as('pastor');
		const list = (await pastor.get('/api/v1/letters/templates')).body as { kind: string | null; name: string; deletable: boolean }[];
		const kinds = list.map((t) => t.kind).filter(Boolean);
		expect(kinds.slice(0, 3)).toEqual(['first_visit', 'missed_you', 'invited']);
		expect(list.at(-1)).toMatchObject({ kind: 'plain', name: 'Plain letter', deletable: false });
		expect((await pastor.del(`/api/v1/letters/templates/${tpl.plain}`)).status).toBe(409);
		for (const t of list) expect(t.name).not.toContain('\u2014');
	});

	it('rejects an unknown field before saving, and keeps each saved version', async () => {
		const clerk = await as('clerk');
		const made = await clerk.post('/api/v1/letters/templates', { name: fake('Thanks'), body: 'Thank you, {first_name}.', allowEmail: false });
		expect(made.status).toBe(201);
		const id = made.body.id;
		const bad = await clerk.patch(`/api/v1/letters/templates/${id}`, { name: made.body.name, body: 'Thank you, {First Name}.' });
		expect(bad.status).toBe(400);
		expect(JSON.stringify(bad.body)).toContain('{First Name} is not a merge field');
		const good = await clerk.patch(`/api/v1/letters/templates/${id}`, { name: made.body.name, body: 'Thank you, {first_name}, for **everything**.' });
		expect(good.status).toBe(200);
		expect(good.body.version).toBe(2);
		const history = (await clerk.get(`/api/v1/letters/templates/${id}/history`)).body;
		expect(history.map((h: { version: number }) => h.version)).toEqual([2, 1]);
		expect((await clerk.del(`/api/v1/letters/templates/${id}`)).status).toBe(200);
		// The deacon can't change templates or send letters; the treasurer can't either.
		expect((await (await as('deacon')).post('/api/v1/letters/templates', { name: 'x' })).status).toBe(403);
		expect((await (await as('treasurer')).post('/api/v1/letters/batches', { templateId: tpl.first_visit, personIds: [] })).status).toBe(403);
	});

	it('previews a template with the sample family, as page pictures', async () => {
		const admin = await as('administrator');
		const r = await admin.post('/api/v1/letters/preview', { sample: true, template: { name: 'x', body: 'Hello {first_name}.\n\n{note}' } });
		expect(r.status).toBe(200);
		expect(r.body.pages).toBe(1);
		expect(r.body.images[0]).toMatch(/^data:image\/png;base64,/);
		const long = await admin.post('/api/v1/letters/preview', { sample: true, template: { name: 'x', body: Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of a long letter that goes on and on.`).join('\n\n') } });
		expect(long.body.pages).toBeGreaterThan(1);
		expect((await admin.post('/api/v1/letters/preview', { sample: true, template: { name: 'x', body: '{nope}' } })).status).toBe(400);
	});

	it('previews church fields from the real settings, not the samples', async () => {
		const admin = await as('administrator');
		const before = (await admin.get('/api/v1/settings/church')).body;
		const times = ['Lord\'s Day school 9:30 am', 'Preaching service 10:30 am'];
		expect((await admin.patch('/api/v1/settings/church', { serviceTimes: times, pastorName: 'Pastor Ezra Testwell' })).status).toBe(200);
		try {
			// The fields, merged, print exactly as the same words typed out.
			const preview = async (body: string) => (await admin.post('/api/v1/letters/preview', { sample: true, template: { name: 'x', body } })).body.images[0];
			const merged = await preview('{service_times}\n\n{pastor_name} of {church_name}');
			const typed = await preview(`${times.join('\n')}\n\nPastor Ezra Testwell of ${before.name}`);
			expect(merged).toBe(typed);
			// The person is still the sample family.
			expect(await preview('{first_name}')).toBe(await preview('Caleb'));
		} finally {
			await admin.patch('/api/v1/settings/church', { serviceTimes: before.serviceTimes ?? [], pastorName: before.pastorName ?? '' });
		}
	});
});

describe('a batch from a saved list', () => {
	const surname = fake('Lettr');
	const f = {} as { caleb: string; martha: string; ruth: string; timmy: string; drifter: string; list: string; couple: string };

	beforeAll(async () => {
		const a = await makeHousehold(`${surname} A`, { postalCode: '47702', address1: '2 Second St' });
		const b = await makeHousehold(`${surname} B`, { postalCode: '47701', address1: '1 First St' });
		f.couple = a.id;
		f.caleb = (await makePerson({ firstName: 'Caleb', lastName: surname, householdId: a.id, householdRole: 'head', birthDate: '1980-02-02', nonMemberStatus: 'visitor' })).id;
		f.martha = (await makePerson({ firstName: 'Martha', lastName: surname, householdId: a.id, householdRole: 'spouse', birthDate: '1982-03-03', nonMemberStatus: 'visitor' })).id;
		f.ruth = (await makePerson({ firstName: 'Ruth', lastName: surname, householdId: b.id, householdRole: 'head', birthDate: '1985-04-04', nonMemberStatus: 'visitor' })).id;
		f.timmy = (await makePerson({ firstName: 'Timmy', lastName: surname, householdId: b.id, householdRole: 'child', birthDate: '2018-05-05', nonMemberStatus: 'visitor' })).id;
		f.drifter = (await makePerson({ firstName: 'Drifter', lastName: surname, nonMemberStatus: 'visitor' })).id;
		const clerk = await as('clerk');
		const list = await clerk.post('/api/v1/lists', { name: fake('Letter list'), filters: { q: surname, status: 'visitors' } });
		expect(list.status).toBe(201);
		f.list = list.body.id;
	});

	it('makes one PDF with one letter per household, in ZIP order, and lists who has no address', async () => {
		const clerk = await as('clerk');
		const r = await clerk.post('/api/v1/letters/batches', { templateId: tpl.first_visit, listId: f.list, note: 'We loved meeting you.', source: 'list' });
		expect(r.status).toBe(201);
		expect(r.body.letters).toBe(2);
		expect(r.body.skipped).toEqual([{ id: f.drifter, name: `Drifter ${surname}`, reason: 'No address on file' }]);
		// Nothing is logged until the letters are printed.
		expect(await one(`select count(*)::int as n from letter_log where batch_id = $1`, [r.body.id])).toEqual({ n: 0 });

		const pages = await pdfPages(await pdf(clerk, r.body.pdfUrl));
		expect(pages).toHaveLength(2);
		// 47701 before 47702. Ruth's letter is for her and Timmy: the envelope says the family, the greeting Ruth.
		expect(pages[0]).toContain(`The ${surname} Family`);
		expect(pages[0]).toContain('Dear Ruth,');
		expect(pages[0]).not.toContain('Timmy');
		expect(pages[1]).toContain(`Caleb and Martha ${surname}`);
		expect(pages[1]).toContain('Dear Caleb and Martha,');
		expect(pages[1]).toContain('2 Second St');
		expect(pages[1]).toContain('We loved meeting you.');
		expect(pages[1]).not.toMatch(/\{[a-z_]+\}/);

		const logs = await q(`select * from letter_log where batch_id = $1 order by household_id`, [r.body.id]);
		expect(logs).toHaveLength(2);
		for (const l of logs) expect(l).toMatchObject({ method: 'printed', person_id: null, final_text: null, note: 'We loved meeting you.' });
		expect(logs.map((l) => l.household_id).sort()).toEqual([f.couple, (await one(`select household_id from person where id = $1`, [f.ruth])).household_id].sort());
		// Opening the PDF again logs nothing more.
		await pdf(clerk, r.body.pdfUrl);
		expect(await one(`select count(*)::int as n from letter_log where batch_id = $1`, [r.body.id])).toEqual({ n: 2 });

		// Labels match the letters, in the same order.
		const labels = await pdfText(await pdf(clerk, r.body.labelsUrl));
		expect(labels.indexOf(`The ${surname} Family`)).toBeGreaterThanOrEqual(0);
		expect(labels.indexOf(`The ${surname} Family`)).toBeLessThan(labels.indexOf(`Caleb and Martha ${surname}`));
	});

	it('one per person writes to each person by name', async () => {
		const clerk = await as('clerk');
		const r = await clerk.post('/api/v1/letters/batches', { templateId: tpl.missed_you, personIds: [f.caleb, f.martha], per: 'person', source: 'visitors' });
		expect(r.body.letters).toBe(2);
		const text = await pdfText(await pdf(clerk, r.body.pdfUrl));
		expect(text).toContain('Dear Caleb,');
		expect(text).toContain('Dear Martha,');
	});

	it('a household letter about a child greets the parents', async () => {
		const clerk = await as('clerk');
		const r = await clerk.post('/api/v1/letters/batches', { templateId: tpl.missed_you, personIds: [f.timmy], source: 'sunday_school' });
		const text = await pdfText(await pdf(clerk, r.body.pdfUrl));
		expect(text).toContain('Dear Ruth,');
	});
});

describe('logging and follow-up', () => {
	it('a first-time visitor letter counts as a contact, shows on the person, and clears the filters', async () => {
		const clerk = await as('clerk');
		const h = await makeHousehold(fake('Visiting'));
		const name = fake('Newcomer');
		const v = (await makePerson({ firstName: 'Nora', lastName: name, householdId: h.id, householdRole: 'head', nonMemberStatus: 'visitor', firstVisitDate: daysAgo(10) })).id;
		const visitors = async (filter: string) => ((await clerk.get(`/api/v1/visitors?${filter ? `filter=${filter}&` : ''}q=${encodeURIComponent(name)}`)).body as { id: string; timesVisited: number; lastContactOutcomes: string[] }[]);
		expect((await visitors('stale')).map((x) => x.id)).toEqual([v]);
		expect((await visitors('no_letter')).map((x) => x.id)).toEqual([v]);

		const draft = await clerk.post('/api/v1/letters/draft', { templateId: tpl.first_visit, personIds: [v], per: 'person' });
		expect(draft.status).toBe(200);
		expect(draft.body.body).toContain('{note}');
		expect(draft.body.body).not.toContain('{first_visit_date}');
		const b = await clerk.post('/api/v1/letters/batches', { templateId: tpl.first_visit, personIds: [v], per: 'person' });
		await pdf(clerk, b.body.pdfUrl);

		expect(await visitors('stale')).toEqual([]);
		expect(await visitors('no_letter')).toEqual([]);
		const all = await visitors('');
		expect(all[0].lastContactOutcomes).toEqual(['letter']);
		// A letter is a contact, not a visit.
		expect(all[0].timesVisited).toBe(0);
		expect((await clerk.get(`/api/v1/people/${v}/visits`)).body).toEqual([]);
		const visit = await one(`select v.source, v.outcomes, v.person_id from letter_log l join visit v on v.id = l.visit_id where l.batch_id = $1`, [b.body.id]);
		expect(visit).toEqual({ source: 'letter', outcomes: ['letter'], person_id: v });

		const page = await clerk.fetch(`/members/${v}`);
		const html = await page.text();
		expect(html).toContain('First-time visitor');
		expect(html).toContain('Open the letter');
		const audit = await one(`select count(*)::int as n from audit_log where entity = 'letter_log' and entity_id = $1`, [b.body.id]);
		expect(audit.n).toBe(1);
	});

	it('an edited one-off keeps its final text, never touches the template, and prints again exactly', async () => {
		const pastor = await as('pastor');
		const h = await makeHousehold(fake('Oneoff'));
		const p = (await makePerson({ firstName: 'Olive', lastName: fake('Oneoff'), householdId: h.id, householdRole: 'head' })).id;
		const before = await one(`select body, version from letter_template where id = $1`, [tpl.plain]);
		const body = 'Thank you for the **pies** at the fellowship, {first_name}.\n\n{note}';
		const b = await pastor.post('/api/v1/letters/batches', { templateId: tpl.plain, personIds: [p], per: 'person', body, ps: 'See you Sunday.' });
		expect(b.status).toBe(201);
		const text = await pdfText(await pdf(pastor, b.body.pdfUrl));
		expect(text).toContain('Thank you for the pies at the fellowship, Olive.');
		expect(text).toContain('P.S. See you Sunday.');
		const log = await one(`select id, final_text, ps from letter_log where batch_id = $1`, [b.body.id]);
		expect(log).toMatchObject({ final_text: body, ps: 'See you Sunday.' });
		expect(await one(`select body, version from letter_template where id = $1`, [tpl.plain])).toEqual(before);
		const again = await pdfText(await pdf(pastor, `/api/v1/letters/log/${log.id}/pdf`));
		expect(again).toContain('Thank you for the pies at the fellowship, Olive.');
		// Changed wording is for one letter only.
		expect((await pastor.post('/api/v1/letters/batches', { templateId: tpl.plain, personIds: [p, (await makePerson({ householdId: h.id })).id], per: 'person', body })).status).toBe(400);
	});

	it('event fields fill in once for the batch', async () => {
		const clerk = await as('clerk');
		const h = await makeHousehold(fake('Invitee'));
		const p = (await makePerson({ firstName: 'Ivan', lastName: fake('Invitee'), householdId: h.id, householdRole: 'head' })).id;
		const b = await clerk.post('/api/v1/letters/batches', { templateId: tpl.invited, personIds: [p], event: { name: 'Fall revival meetings', date: 'Sunday, March 7', time: '6:00 pm', place: 'In the church auditorium' } });
		const text = await pdfText(await pdf(clerk, b.body.pdfUrl));
		expect(text).toContain('Fall revival meetings');
		expect(text).toContain('Sunday, March 7 at 6:00 pm');
		expect(text).toContain('In the church auditorium');
	});

	it('prints as an ordinary letter when window placement is off', async () => {
		const admin = await as('administrator');
		expect((await admin.put('/api/v1/letters/settings', { windowEnvelope: false })).status).toBe(200);
		try {
			const h = await makeHousehold(fake('Plainwin'));
			const p = (await makePerson({ firstName: 'Paula', lastName: fake('Plainwin'), householdId: h.id, householdRole: 'head' })).id;
			const b = await admin.post('/api/v1/letters/batches', { templateId: tpl.first_visit, personIds: [p] });
			expect(await pdfText(await pdf(admin, b.body.pdfUrl))).toContain('Paula');
		} finally {
			await admin.put('/api/v1/letters/settings', { windowEnvelope: true });
		}
	});
});

describe('the email path', () => {
	it('emails one letter with the PDF attached, and logs it as emailed', async () => {
		await q(`insert into setting (key, value) values ('email', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ host: 'smtp.letters.test', port: 587, user: '', password: '', from: 'office@example.org', secure: false })]);
		const clerk = await as('clerk');
		const email = `${fake('letter').toLowerCase().replace(/[^a-z0-9]/g, '')}@mail.example.org`;
		const h = await makeHousehold(fake('Mailed'));
		const p = (await makePerson({ firstName: 'Mabel', lastName: fake('Mailed'), householdId: h.id, householdRole: 'head', email, firstVisitDate: daysAgo(3) })).id;
		const since = Date.now();
		const r = await clerk.post('/api/v1/letters/email', { templateId: tpl.first_visit, personIds: [p], per: 'person', note: 'Glad you came.' });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		let mail: { to: string; subject: string; text: string; attachments: { filename: string; pdf: boolean }[] } | null = null;
		for (let i = 0; i < 50 && !mail; i++) {
			for (const file of await readdir(MAIL_DIR).catch(() => [] as string[])) {
				if (Number(file.split('-')[0]) < since) continue;
				const m = JSON.parse(await readFile(`${MAIL_DIR}/${file}`, 'utf8').catch(() => '{}'));
				if (m.to === email) mail = m;
			}
			if (!mail) await new Promise((res) => setTimeout(res, 100));
		}
		expect(mail).not.toBeNull();
		expect(mail!.subject).toMatch(/^A letter from /);
		expect(mail!.text).toContain('Dear Mabel,');
		expect(mail!.text).toContain('Glad you came.');
		expect(mail!.attachments).toEqual([expect.objectContaining({ pdf: true })]);
		expect(await one(`select method from letter_log where person_id = $1`, [p])).toEqual({ method: 'emailed' });
		// The emailed PDF is kept in the person's Documents, linked to the log entry.
		expect(await one(`select d.source, d.category, d.content_type from document d join letter_log l on l.id = d.letter_log_id where l.person_id = $1`, [p])).toEqual({ source: 'letter', category: 'Letter', content_type: 'application/pdf' });
		expect(await one(`select email_key, status from email_log where "to" = $1`, [email])).toEqual({ email_key: 'letter', status: 'sent' });
		// A template that is for printing only can't be emailed.
		const printOnly = await clerk.post('/api/v1/letters/templates', { name: fake('Print only'), body: 'Hello.', allowEmail: false });
		expect((await clerk.post('/api/v1/letters/email', { templateId: printOnly.body.id, personIds: [p], per: 'person' })).status).toBe(400);
		await clerk.del(`/api/v1/letters/templates/${printOnly.body.id}`);
	});
});
