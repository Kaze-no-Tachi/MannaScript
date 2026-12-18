import { requireAny } from '$lib/server/actor';
import { getPerson } from '$lib/server/services/people';
import { listCustomFields } from '$lib/server/services/customFields';
import { EVENT_LABEL } from '$lib/churchbook';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const a = requireAny(locals.actor, 'people.edit');
	const { person, household, status, events } = await getPerson(a, params.id);
	// The status shown is the church book's (derived), never the stored non-member status.
	const rec = events.find((e) => e.type.startsWith('received_'));
	return {
		person,
		household,
		status,
		received: rec ? { date: rec.eventDate, label: EVENT_LABEL[rec.type] ?? rec.type } : null,
		customFields: (await listCustomFields(a)).filter((f) => f.active).map((f) => ({ key: f.key, label: f.label, type: f.type, choices: f.choices }))
	};
};
