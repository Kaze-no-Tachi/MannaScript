import { as } from './session';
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

/** Puts a person in a Sunday school class taught by the given user (the class table is a phase 1 stub). */
export async function enrollInClassTaughtBy(personId: string, teacherUserId: string) {
	const [c] = await q(`insert into ss_class (name) values ('Test class') returning id`);
	await q(`insert into ss_class_teacher (class_id, user_id) values ($1, $2)`, [c.id, teacherUserId]);
	await q(`insert into ss_enrollment (class_id, person_id) values ($1, $2)`, [c.id, personId]);
	return c.id as string;
}
