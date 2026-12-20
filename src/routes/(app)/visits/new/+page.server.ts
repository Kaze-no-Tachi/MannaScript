import { requireAny } from '#lib/server/actor';
import { getPerson } from '#lib/server/services/people';
import { visitationWorkers } from '#lib/server/services/visits';
import { assigneeNames, myPersonId, myTeamIds } from '#lib/server/services/workers';
import { db } from '#lib/server/db';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	const personId = url.searchParams.get('person');
	let person = null;
	if (personId) {
		const p = await getPerson(a, personId);
		const saved = await import('#lib/server/db').then(async ({ db, schema }) => {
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
			assignee: p.person.followUpTeamId ? `team:${p.person.followUpTeamId}` : p.person.followUpPersonId ? `person:${p.person.followUpPersonId}` : null,
			assigneeName: (await assigneeNames(db, p.person.followUpPersonId ? [p.person.followUpPersonId] : [], p.person.followUpTeamId ? [p.person.followUpTeamId] : [])).get(p.person.followUpTeamId ?? p.person.followUpPersonId ?? '') ?? null,
			alreadySaved: saved ? { date: saved.eventDate } : null
		};
	}
	const pickers = await visitationWorkers(a);
	const mePerson = await myPersonId(a);
	// Who went, filled in: me, plus my teammates when the stop is assigned to my team.
	const teams = await myTeamIds(a);
	const teamId = person?.assignee?.startsWith('team:') ? person.assignee.slice(5) : null;
	const teammates = teamId && teams.includes(teamId) ? (pickers.teams.find((t) => t.id === teamId)?.members.map((m) => m.personId) ?? []) : [];
	return {
		person,
		pickers,
		me: { id: a.userId, name: a.name, personId: mePerson },
		defaultWorkers: [...new Set([...(mePerson ? [mePerson] : []), ...teammates])],
		back: url.searchParams.get('back') ?? ''
	};
};
