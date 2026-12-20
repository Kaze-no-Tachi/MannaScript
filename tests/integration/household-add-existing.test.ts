/**
 * Bringing someone already in MannaScript into a household: the same move as "Move to another household",
 * with their relationship to the head, a household left empty kept or archived, and a new household.
 */
import { describe, it, expect } from 'vitest';
import { as, ROLES } from '../helpers/session';
import { auditSince, maxAuditId, one, q } from '../helpers/db';
import { makeHousehold, makePerson } from '../helpers/fixtures';
import { builtinPermissions } from '../../src/lib/permissions';

async function memberIds(householdId: string) {
	const r = await (await as('clerk')).get(`/api/v1/households/${householdId}`);
	return r.body.members.map((m: any) => m.id);
}

describe('add an existing person to a household', () => {
	it('moves them in as the head\'s spouse, records the family link, and both pages show it', async () => {
		const smith = await makeHousehold();
		const jones = await makeHousehold();
		const head = await makePerson({ firstName: 'Ruth', householdId: jones.id, householdRole: 'head' });
		const ben = await makePerson({ firstName: 'Benjamin', householdId: smith.id, householdRole: 'child' });
		await makePerson({ householdId: smith.id, householdRole: 'head' }); // someone stays behind
		const mark = await maxAuditId();
		const r = await (await as('clerk')).post(`/api/v1/people/${ben.id}/move`, { householdId: jones.id, relationshipToHead: 'spouse', date: '2026-12-01' });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body).toMatchObject({ householdId: jones.id, householdRole: 'spouse', archivedHouseholdId: null });

		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['move person', 'create relationship']);
		expect(await memberIds(jones.id)).toEqual(expect.arrayContaining([head.id, ben.id]));
		expect(await memberIds(smith.id)).not.toContain(ben.id);
		const page = (await (await as('clerk')).get(`/api/v1/people/${ben.id}`)).body;
		expect(page.person.householdId).toBe(jones.id);
		expect(page.household.id).toBe(jones.id);
		expect(page.householdMembers.map((m: any) => m.id)).toContain(head.id);
		expect(page.relationships.map((x: any) => x.personId)).toContain(head.id);
		const rel = await one('select kind from relationship where person_id = $1 and related_person_id = $2', [ben.id, head.id]);
		expect(rel).toEqual({ kind: 'spouse' });
		const hist = await q('select household_id, end_date from household_history where person_id = $1 order by start_date', [ben.id]);
		expect(hist.find((x) => x.household_id === smith.id)?.end_date).toBe('2026-12-01');
		expect(hist.find((x) => x.household_id === jones.id)?.end_date).toBeNull();
	});

	it('a child is stored as the head being their parent; parent and other set the role to Other', async () => {
		const h = await makeHousehold();
		const head = await makePerson({ householdId: h.id, householdRole: 'head' });
		const kid = await makePerson();
		const grandma = await makePerson();
		const clerk = await as('clerk');
		expect((await clerk.post(`/api/v1/people/${kid.id}/move`, { householdId: h.id, relationshipToHead: 'child' })).body.householdRole).toBe('child');
		expect(await one('select kind from relationship where person_id = $1 and related_person_id = $2', [head.id, kid.id])).toEqual({ kind: 'parent' });
		expect((await clerk.post(`/api/v1/people/${grandma.id}/move`, { householdId: h.id, relationshipToHead: 'parent' })).body.householdRole).toBe('other');
		expect(await one('select kind from relationship where person_id = $1 and related_person_id = $2', [grandma.id, head.id])).toEqual({ kind: 'parent' });
	});

	it('from a household that becomes empty: archive it when asked, with an audit row', async () => {
		const old = await makeHousehold();
		const to = await makeHousehold();
		const p = await makePerson({ householdId: old.id, householdRole: 'head' });
		const mark = await maxAuditId();
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/move`, { householdId: to.id, relationshipToHead: 'other', emptyHousehold: 'archive' });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body.archivedHouseholdId).toBe(old.id);
		const rows = await auditSince(mark);
		expect(rows.map((x) => `${x.action} ${x.entity}`)).toEqual(['move person', 'delete household']);
		expect(rows[1].meta.reason).toMatch(/archived/);
		expect((await (await as('clerk')).get(`/api/v1/households/${old.id}`)).status).toBe(404);
		// History still points at the archived household.
		expect(await one('select count(*)::int as n from household_history where person_id = $1 and household_id = $2', [p.id, old.id])).toEqual({ n: 1 });
	});

	it('from a household that becomes empty: keep it when asked (and by default)', async () => {
		for (const emptyHousehold of ['keep', undefined]) {
			const old = await makeHousehold();
			const to = await makeHousehold();
			const p = await makePerson({ householdId: old.id, householdRole: 'head' });
			const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/move`, { householdId: to.id, relationshipToHead: 'other', emptyHousehold });
			expect(r.body.archivedHouseholdId).toBeNull();
			expect((await (await as('clerk')).get(`/api/v1/households/${old.id}`)).status).toBe(200);
			expect(await memberIds(old.id)).toEqual([]);
		}
	});

	it('does not archive a household someone still lives in, even when asked', async () => {
		const old = await makeHousehold();
		const to = await makeHousehold();
		const p = await makePerson({ householdId: old.id, householdRole: 'child' });
		await makePerson({ householdId: old.id, householdRole: 'head' });
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/move`, { householdId: to.id, relationshipToHead: 'other', emptyHousehold: 'archive' });
		expect(r.body.archivedHouseholdId).toBeNull();
		expect((await (await as('clerk')).get(`/api/v1/households/${old.id}`)).status).toBe(200);
	});

	it('Move to another household can start a new household', async () => {
		const p = await makePerson();
		const mark = await maxAuditId();
		const r = await (await as('clerk')).post(`/api/v1/people/${p.id}/move`, { newHousehold: { name: `${p.lastName} household` } });
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body.householdRole).toBe('head');
		expect((await auditSince(mark)).map((x) => `${x.action} ${x.entity}`)).toEqual(['create household', 'move person']);
		expect(await memberIds(r.body.householdId)).toEqual([p.id]);
		expect((await (await as('clerk')).post(`/api/v1/people/${p.id}/move`, {})).status).toBe(400);
	});

	it('only people.edit can move someone in', async () => {
		const to = await makeHousehold();
		for (const role of ROLES) {
			const p = await makePerson();
			const r = await (await as(role)).post(`/api/v1/people/${p.id}/move`, { householdId: to.id, relationshipToHead: 'other' });
			if (builtinPermissions(role).includes('people.edit')) expect(r.status, role).toBe(200);
			else expect(r.status, role).toBe(403);
		}
	});
});
