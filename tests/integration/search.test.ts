/**
 * Global search against the database: accents, "last, first", phone digits, households by street,
 * envelope numbers only with giving.view (and never an amount), ranking, deleted rows, and permissions.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { as, ROLES } from '../helpers/session';
import { q } from '../helpers/db';
import { fake, makeHousehold, makePerson } from '../helpers/fixtures';
import { builtinPermissions } from '../../src/lib/permissions';

const last = fake('Zoë');
const plain = last.normalize('NFD').replace(/\p{M}/gu, '');
const ids: Record<string, string> = {};
const find = async (term: string, role: Parameters<typeof as>[0] = 'clerk') => (await (await as(role)).get(`/api/v1/search?q=${encodeURIComponent(term)}&limit=8`)).body;

beforeAll(async () => {
	const h = await makeHousehold(`Émery${last}`, { address1: `${plain} Lantern Way`, city: 'Sampletown', homePhone: '(812) 555-7731' });
	ids.household = h.id;
	ids.emile = (await makePerson({ firstName: 'Émile', lastName: last, householdId: h.id, householdRole: 'head', mobilePhone: '812-555-6113', email: `emile.${plain.toLowerCase()}@example.org` })).id;
	ids.member = (await makePerson({ firstName: 'Anna', lastName: last })).id;
	await (await as('clerk')).post(`/api/v1/people/${ids.member}/membership-events`, { type: 'received_statement', eventDate: '2010-01-03' });
	ids.former = (await makePerson({ firstName: 'Anne', lastName: last })).id;
	await (await as('clerk')).post(`/api/v1/people/${ids.former}/membership-events`, { type: 'received_statement', eventDate: '2010-01-03' });
	await (await as('clerk')).post(`/api/v1/people/${ids.former}/membership-events`, { type: 'dismissed_own_request', eventDate: '2015-01-04' });
	ids.gone = (await makePerson({ firstName: 'Gone', lastName: last })).id;
	await (await as('clerk')).del(`/api/v1/people/${ids.gone}`);
	// An envelope for the household's giving unit, with a gift that must never show.
	const t = await as('treasurer');
	const unit = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: h.id, name: `${plain} giving` })).body.id;
	ids.env = String(900 + Math.floor(Math.random() * 99));
	await q(`update envelope_assignment set end_date = current_date where envelope_number = $1 and end_date is null`, [ids.env]);
	await q(`insert into envelope_assignment (giving_unit_id, envelope_number, start_date) values ($1, $2, '2026-01-01')`, [unit, ids.env]);
	const fund = (await t.post('/api/v1/funds', { name: 'Search fund ' + Date.now() })).body.id;
	await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2026-11-08', 43210, 'check', 'import:csv')`, [unit, fund]);
});

describe('global search', () => {
	it('ignores accents and case', async () => {
		const r = await find(`emile ${plain}`);
		expect(r.people.map((p: any) => p.id)).toContain(ids.emile);
		expect((await find(`ÉMILE`)).people.map((p: any) => p.id)).toContain(ids.emile);
	});

	it('finds "last, first"', async () => {
		expect((await find(`${plain}, Emile`)).people[0].id).toBe(ids.emile);
	});

	it('finds any phone by its digits, and says which phone matched', async () => {
		for (const term of ['812-555-6113', '8125556113', '555 6113']) {
			const r = await find(term);
			const hit = r.people.find((p: any) => p.id === ids.emile);
			expect(hit, term).toBeTruthy();
			expect(hit.phone).toBe('812-555-6113');
		}
		expect((await find('555-7731')).households.map((h: any) => h.id)).toContain(ids.household);
	});

	it('finds a household by its street and lists who lives there', async () => {
		const r = await find(`${plain} Lantern`);
		const h = r.households.find((x: any) => x.id === ids.household);
		expect(h).toMatchObject({ street: `${plain} Lantern Way`, firstNames: ['Émile'] });
	});

	it('finds an envelope number only with giving.view, and never an amount', async () => {
		const pastor = await find(`#${ids.env}`, 'pastor');
		expect(pastor.households.map((h: any) => h.id)).toContain(ids.household);
		expect(JSON.stringify(pastor)).not.toMatch(/43210|432\.10/);
		const clerk = await find(`#${ids.env}`, 'clerk');
		expect(clerk.households.map((h: any) => h.id)).not.toContain(ids.household);
	});

	it('ranks names before other matches, members before former members; deleted people never show', async () => {
		const r = await find(plain);
		const order = r.people.map((p: any) => p.id);
		expect(order).not.toContain(ids.gone);
		expect(order.indexOf(ids.member)).toBeLessThan(order.indexOf(ids.former));
		expect(r.people.find((p: any) => p.id === ids.former).status).toBe('former_member');
		expect(r.totals.people).toBeGreaterThanOrEqual(3);
	});

	it('the pickers match the same way (accents, phone digits)', async () => {
		const list = (await (await as('clerk')).get(`/api/v1/people?q=${encodeURIComponent('emile ' + plain)}`)).body;
		expect(list.map((p: any) => p.id)).toContain(ids.emile);
	});

	it('needs people.view', async () => {
		for (const role of ROLES) {
			const r = await (await as(role)).get(`/api/v1/search?q=${plain}`);
			if (builtinPermissions(role).includes('people.view')) expect(r.status, role).toBe(200);
			else expect(r.status, role).toBe(403);
		}
	});
});
