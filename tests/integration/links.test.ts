import { describe, it, expect, beforeAll } from 'vitest';
import { as, base, userOf } from '../helpers/session';
import { Client } from '../helpers/client';
import { makeHousehold, makePerson, enrollInClassTaughtBy, fake } from '../helpers/fixtures';

const html = async (c: Client, path: string) => (await c.fetch(path, { headers: { accept: 'text/html' } })).text();

let h: { id: string; name: string };
let head: { id: string; firstName: string; lastName: string };
let unitId: string;
let envelope: string;
let givingOnly: Client;

beforeAll(async () => {
	h = await makeHousehold('Linked');
	head = await makePerson({ householdId: h.id, householdRole: 'head', firstName: 'Linkhead' });
	await enrollInClassTaughtBy(head.id, userOf('teacher').id);
	const t = await as('treasurer');
	envelope = 'LK' + Date.now().toString().slice(-6);
	unitId = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: 'Linked family', envelopeNumber: envelope, startDate: '2026-01-01' })).body.id;

	// A custom role that sees giving but not members.
	const admin = await as('administrator');
	const role = (await admin.post('/api/v1/roles', { name: 'Giving viewer ' + fake('r'), cloneFrom: 'treasurer' })).body;
	await admin.patch(`/api/v1/roles/${role.id}`, { permissions: ['giving.view'] });
	const email = fake('givingonly').toLowerCase() + '@test.example';
	await admin.post('/api/v1/users', { name: 'Giving Only', email, password: 'giving-only-password', roleKeys: [role.key] });
	givingOnly = new Client(base());
	if (!(await givingOnly.signIn(email, 'giving-only-password')).ok) throw new Error('giving-only sign-in failed');
});

describe('names link where the viewer may open the page', () => {
	it('giving unit page: member names link for the treasurer, plain for a giving-only role', async () => {
		expect(await html(await as('treasurer'), `/giving/${unitId}`)).toContain(`href="/members/${head.id}"`);
		const page = await html(givingOnly, `/giving/${unitId}`);
		expect(page).toContain('Linkhead');
		expect(page).not.toContain(`href="/members/${head.id}"`);
	});

	it('household page: a giving unit link for giving roles only', async () => {
		expect(await html(await as('treasurer'), `/households/${h.id}`)).toContain(`href="/giving/${unitId}"`);
		expect(await html(await as('clerk'), `/households/${h.id}`)).not.toContain('/giving/');
	});

	it('members list and directory: household links for the clerk, plain names for a teacher', async () => {
		const clerk = await as('clerk');
		expect(await html(clerk, `/visitors?q=${head.lastName}`)).toContain(`href="/households/${h.id}"`);
		expect(await html(clerk, '/directory?visitors=1')).toContain(`href="/households/${h.id}"`);
		const teacher = await as('teacher');
		const list = await html(teacher, '/members');
		expect(list).toContain(head.lastName);
		expect(list).toContain(`href="/members/${head.id}"`);
		expect(list).not.toContain(`href="/households/${h.id}"`);
		expect(await html(teacher, '/directory?visitors=1')).not.toContain(`href="/households/${h.id}"`);
	});

	it('offering screen: giver names link to the giving unit for the treasurer, plain for the counter', async () => {
		const fund = (await (await as('treasurer')).post('/api/v1/funds', { name: 'Link fund ' + fake('f') })).body.id;
		const counter = await as('counter');
		const b = (await counter.post('/api/v1/batches', { batchDate: '2026-12-20', label: 'Link count', expectedCashCents: 0, expectedCheckCents: 0 })).body;
		await counter.post(`/api/v1/batches/${b.id}/entries`, { envelopeNumber: envelope, gifts: [{ fundId: fund, amountCents: 100 }] });
		const counterPage = await html(counter, `/giving/offerings/${b.id}`);
		expect(counterPage).toContain('Linked family');
		expect(counterPage).not.toContain(`href="/giving/${unitId}"`);
		expect(await html(await as('treasurer'), `/giving/offerings/${b.id}`)).toContain(`href="/giving/${unitId}"`);
	});

	it('member profile: family members link to their profiles', async () => {
		const spouse = await makePerson({ householdId: h.id, householdRole: 'spouse', firstName: 'Linkspouse' });
		const page = await html(await as('clerk'), `/members/${head.id}`);
		expect(page).toContain(`href="/members/${spouse.id}"`);
		expect(page).toContain(`href="/households/${h.id}"`);
	});
});
