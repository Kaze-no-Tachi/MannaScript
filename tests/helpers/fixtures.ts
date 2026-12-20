import { as, userOf, type RoleKey } from './session';
import { q } from './db';

let n = 0;
/** A unique, obviously fictional surname for each test record. */
export function fake(prefix = 'Testperson') {
	n += 1;
	return `${prefix}${Date.now().toString(36).slice(-4)}${n}`;
}

export async function makeHousehold(name = fake('Household'), extra: Record<string, string> = {}) {
	const clerk = await as('clerk');
	const r = await clerk.post('/api/v1/households', { name: `${name} household`, address1: '100 Sample St', city: 'Sampletown', state: 'IN', postalCode: '47700', ...extra });
	if (r.status !== 201) throw new Error('household: ' + JSON.stringify(r.body));
	return r.body as { id: string; name: string };
}

export async function makePerson(fields: Record<string, unknown> = {}) {
	const clerk = await as('clerk');
	const r = await clerk.post('/api/v1/people', { firstName: 'Testy', lastName: fake(), ...fields });
	if (r.status !== 201) throw new Error('person: ' + JSON.stringify(r.body));
	return r.body as { id: string; firstName: string; lastName: string; householdId: string | null };
}

export async function addEvent(personId: string, type: string, eventDate: string, extra: Record<string, unknown> = {}) {
	const clerk = await as('clerk');
	return clerk.post(`/api/v1/people/${personId}/membership-events`, { type, eventDate, ...extra });
}

/** Puts a person in a Sunday school class (a group of kind "class") led by the given user. */
export async function enrollInClassTaughtBy(personId: string, teacherUserId: string) {
	const [c] = await q(`insert into "group" (name, kind, takes_attendance) values ('Test class', 'class', true) returning id`);
	await q(`insert into group_member (group_id, user_id, role) values ($1, $2, 'leader')`, [c.id, teacherUserId]);
	await q(`insert into group_member (group_id, person_id, role) values ($1, $2, 'member')`, [c.id, personId]);
	return c.id as string;
}

/** Who is on the "Baptism not recorded" list on the Spiritual records page. */
export async function notRecorded(role: 'clerk' | 'deacon' = 'clerk') {
	const html = await (await (await as(role)).fetch('/spiritual', { headers: { accept: 'text/html' } })).text();
	const section = html.split('Recorded in')[0];
	return [...section.matchAll(/href="\/members\/([0-9a-f-]{36})#spiritual"/g)].map((m) => m[1]);
}

/**
 * The person record linked to a test user, created and linked on first use. A user with visitation.log
 * and a linked person is a visitation worker, so this is how tests assign follow-ups to a role.
 */
export async function personOf(role: RoleKey) {
	const u = userOf(role);
	const [r] = await q('select person_id from "user" where id = $1', [u.id]);
	if (r?.person_id) return r.person_id as string;
	const [p] = await q(`insert into person (first_name, last_name) values ('Worker', $1) returning id`, [`${role[0].toUpperCase()}${role.slice(1)}`]);
	await q('update "user" set person_id = $1 where id = $2', [p.id, u.id]);
	return p.id as string;
}
