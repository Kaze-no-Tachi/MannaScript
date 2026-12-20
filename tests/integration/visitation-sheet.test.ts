import { describe, it, expect, beforeAll } from 'vitest';
import { as } from '../helpers/session';
import { q } from '../helpers/db';
import { makeHousehold, makePerson, fake, personOf } from '../helpers/fixtures';

const ids: Record<string, string> = {};

beforeAll(async () => {
	const v = await as('visitation');
	const me = `person:${await personOf('visitation')}`;
	const clerk = `person:${await personOf('clerk')}`;
	ids.me = me;
	const last = fake('Sheet');
	const h = await makeHousehold('Sheet', { postalCode: '47999', address1: '12 Example Lane', city: 'Sampleville', state: 'IN' });
	ids.head = (await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Ada', lastName: last, nonMemberStatus: 'visitor' })).id;
	ids.spouse = (await makePerson({ householdId: h.id, householdRole: 'spouse', firstName: 'Ben', lastName: last, nonMemberStatus: 'visitor' })).id;
	await v.post('/api/v1/visits', { householdId: h.id, outcomes: ['not_home', 'left_card'], assignee: me, nextStep: 'Try again Tuesday' });
	const h2 = await makeHousehold('Other', { postalCode: '47111' });
	ids.clerks = (await makePerson({ householdId: h2.id, householdRole: 'head', nonMemberStatus: 'prospect' })).id;
	await v.post(`/api/v1/visits`, { personId: ids.clerks, outcomes: ['phone_call'], assignee: clerk, nextStep: 'Visit' });
});

describe('visitation sheet', () => {
	it('groups by assignee and keeps a household together', async () => {
		const r = await (await as('visitation')).get(`/api/v1/visitation/sheet?team=${ids.me}`);
		expect(r.status).toBe(200);
		expect(r.body.groups.map((g: any) => g.assigneeId)).toEqual([ids.me]);
		const entry = r.body.groups[0].entries.find((e: any) => e.personIds.some((p: any) => p.id === ids.head));
		expect(entry.personIds.map((p: any) => p.id)).toEqual([ids.head, ids.spouse]);
		expect(entry.names).toMatch(/^Ada and Ben /);
		expect(entry.address).toEqual(['12 Example Lane', 'Sampleville, IN 47999']);
		const all = r.body.groups.flatMap((g: any) => g.entries.flatMap((e: any) => e.personIds.map((p: any) => p.id)));
		expect(all).not.toContain(ids.clerks);
	});

	it('filters by area', async () => {
		const r = await (await as('visitation')).get('/api/v1/visitation/sheet?zip=47111');
		const all = r.body.groups.flatMap((g: any) => g.entries.flatMap((e: any) => e.personIds.map((p: any) => p.id)));
		expect(all).toContain(ids.clerks);
		expect(all).not.toContain(ids.head);
		expect((await (await as('visitation')).get('/api/v1/visitation/sheet?zip=abc')).status).toBe(400);
	});

	it('renders the PDF with only the chosen team', async () => {
		const team = `person:${await personOf('clerk')}`;
		const res = await (await as('visitation')).fetch(`/api/v1/pdf/visitation-sheet?team=${team}`);
		const buf = Buffer.from(await res.arrayBuffer());
		expect(res.status, buf.toString().slice(0, 500)).toBe(200);
		expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
		const json = (await (await as('visitation')).get(`/api/v1/visitation/sheet?team=${team}`)).body;
		const [logged] = await q(`select meta from audit_log where entity = 'pdf' and entity_id = 'visitation-sheet' order by id desc limit 1`);
		expect(logged.meta.team).toEqual([team]);
		expect(logged.meta.entries).toBe(json.groups.reduce((n: number, g: any) => n + g.entries.length, 0));
		expect(json.groups.every((g: any) => g.assigneeId === team)).toBe(true);
		expect((await (await as('deacon')).fetch(`/api/v1/pdf/visitation-sheet`)).status).toBe(403);
	});
});
