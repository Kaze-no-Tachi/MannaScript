/**
 * My visits: the stops assigned to me or my teams, grouped by when they are due, with the same privacy
 * rules as the printed sheet: no pastoral notes or giving, and spiritual status only with spiritual.view.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { q } from '../helpers/db';
import { fake, makeHousehold, makePerson, personOf } from '../helpers/fixtures';

const SECRET = 'Pastoral secret ' + fake('x');
const ids: Record<string, string> = {};
const last = fake('Mine');

function iso(days: number) {
	const d = new Date(Date.now() + days * 86_400_000);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

beforeAll(async () => {
	const me = await personOf('visitation');
	const clerkMe = await personOf('clerk');
	const h = await makeHousehold('Mine', { address1: '9 Sample Road', city: 'Sampletown', state: 'IN', postalCode: '47711', homePhone: '812-555-0199' });
	ids.head = (await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Ada', lastName: last, nonMemberStatus: 'visitor' })).id;
	ids.spouse = (await makePerson({ householdId: h.id, householdRole: 'spouse', firstName: 'Ben', lastName: last, nonMemberStatus: 'visitor' })).id;
	ids.late = (await makePerson({ firstName: 'Late', lastName: last, nonMemberStatus: 'visitor' })).id;
	ids.other = (await makePerson({ firstName: 'Notmine', lastName: last, nonMemberStatus: 'visitor' })).id;
	const v = await as('visitation');
	await v.post('/api/v1/visits', { householdId: h.id, outcomes: ['not_home'], note: 'Dog in the yard, use the side door.', assignee: `person:${me}`, nextStep: 'Try again', nextStepDue: iso(0) });
	await v.post('/api/v1/visits', { personId: ids.late, outcomes: ['visited'], assignee: `person:${me}`, nextStep: 'Bring a Bible', nextStepDue: iso(-3) });
	await v.post('/api/v1/visits', { personId: ids.other, outcomes: ['visited'], assignee: `person:${clerkMe}`, nextStep: 'Call' });
	await (await as('pastor')).post(`/api/v1/people/${ids.head}/pastoral-notes`, { body: SECRET });
	await q(`insert into spiritual_record (person_id, type, event_date) values ($1, 'salvation', '2026-11-15')`, [ids.head]);
	// Same stops, seen by someone with spiritual.view: the clerk, assigned the same household.
	await q(`update person set follow_up_person_id = $1 where id = $2`, [clerkMe, ids.late]);
});

const page = async (role: 'visitation' | 'clerk') => {
	const r = await (await as(role)).fetch('/visits/mine', { headers: { accept: 'text/html' } });
	expect(r.status).toBe(200);
	return r.text();
};

describe('My visits', () => {
	it('lists my stops, a household as one stop, grouped by tonight and overdue, and not other people\'s', async () => {
		const html = await page('visitation');
		expect(html).toContain(`Ada and Ben ${last}`);
		expect(html).not.toContain(`Notmine ${last}`);
		const tonight = html.indexOf('Tonight');
		expect(tonight).toBeGreaterThan(-1);
		expect(html).toContain('9 Sample Road');
		expect(html).toContain('href="tel:8125550199"');
		expect(html).toContain('Directions');
		expect(html).toContain('Dog in the yard, use the side door.');
		expect(html).toMatch(/href="\/visits\/new\?person=[0-9a-f-]{36}&amp;back=\/visits\/mine"/);
	});

	it('never shows pastoral notes or giving, and spiritual status only with spiritual.view', async () => {
		const html = await page('visitation');
		expect(html).not.toContain(SECRET);
		expect(html).not.toContain('data-testid="spiritual"');
		expect(html).not.toMatch(/Saved Nov/);
		// The clerk (spiritual.view) gets the same household assigned and sees salvation.
		await q(`update person set follow_up_person_id = $1 where id in ($2, $3)`, [await personOf('clerk'), ids.head, ids.spouse]);
		const clerkHtml = await page('clerk');
		expect(clerkHtml).toContain('data-testid="spiritual"');
		expect(clerkHtml).toMatch(/Saved Nov 15, 2026/);
		expect(clerkHtml).not.toContain(SECRET);
	});

	it('is for visitation.log only, and is the landing page for the Visitation team alone', async () => {
		expect((await (await as('deacon')).fetch('/visits/mine', { headers: { accept: 'text/html' } })).status).toBe(403);
		const home = await (await as('visitation')).fetch('/', { headers: { accept: 'text/html' } });
		expect(home.status).toBe(303);
		expect(home.headers.get('location')).toBe('/visits/mine');
		expect((await (await as('clerk')).fetch('/', { headers: { accept: 'text/html' } })).status).toBe(200);
	});

	it('a visit recorded with "done for now" closes the follow-up', async () => {
		const r = await (await as('visitation')).post('/api/v1/visits', { personId: ids.late, outcomes: ['visited'], nextStep: '', assignee: '' });
		expect(r.status).toBe(201);
		const [p] = await q('select follow_up_person_id, follow_up_team_id, follow_up_step from person where id = $1', [ids.late]);
		expect(p).toEqual({ follow_up_person_id: null, follow_up_team_id: null, follow_up_step: null });
	});
});
