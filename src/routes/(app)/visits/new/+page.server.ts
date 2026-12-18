import { requireAny } from '$lib/server/actor';
import { getPerson } from '$lib/server/services/people';
import { visitationWorkers } from '$lib/server/services/visits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	const personId = url.searchParams.get('person');
	let person = null;
	if (personId) {
		const p = await getPerson(a, personId);
		const saved = await import('$lib/server/db').then(async ({ db, schema }) => {
			const { and, eq, isNull } = await import('drizzle-orm');
			const [s] = await db
				.select({ eventDate: schema.spiritualRecord.eventDate })
				.from(schema.spiritualRecord)
				.where(and(eq(schema.spiritualRecord.personId, personId), eq(schema.spiritualRecord.type, 'salvation'), isNull(schema.spiritualRecord.deletedAt)));
			return s ?? null;
		});
		person = {
			id: p.person.id,
			name: `${p.person.preferredName ?? p.person.firstName} ${p.person.lastName}`,
			householdName: p.household?.name ?? null,
			followUpStep: p.person.followUpStep,
			followUpDue: p.person.followUpDue,
			followUpUserId: p.person.followUpUserId,
			alreadySaved: saved ? { date: saved.eventDate } : null
		};
	}
	return { person, workers: await visitationWorkers(a), me: { id: a.userId, name: a.name }, back: url.searchParams.get('back') ?? '' };
};
