import { can } from '$lib/server/actor';
import { getPerson } from '$lib/server/services/people';
import { listPastoralNotes } from '$lib/server/services/churchbook';
import { listHouseholds } from '$lib/server/services/households';
import { listCustomFields } from '$lib/server/services/customFields';
import { listVisits } from '$lib/server/services/visits';
import { personGroups } from '$lib/server/services/groups';
import { tagsFor } from '$lib/server/services/tags';
import { givingForPerson } from '$lib/server/services/givingPanel';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const a = locals.actor;
	const profile = await getPerson(a, params.id);
	return {
		...profile,
		pastoral: can(a, 'pastoral.view') ? await listPastoralNotes(a, params.id) : null,
		visits: await listVisits(a, params.id),
		groups: await personGroups(a, [params.id]),
		tags: can(a, 'people.view') ? ((await tagsFor('person', [params.id])).get(params.id) ?? []) : null,
		// Giving never reaches anyone without giving.view: the panel is not even loaded for them.
		giving: can(a, 'giving.view') ? await givingForPerson(a, params.id) : null,
		households: can(a, 'people.edit') ? (await listHouseholds(a)).map((h) => ({ id: h.id, name: h.name })) : [],
		customFields: can(a, 'people.view') ? (await listCustomFields(a)).filter((f) => f.active) : [],
		can: {
			edit: can(a, 'people.edit'),
			spiritualEdit: can(a, 'spiritual.edit'),
			pastoralEdit: can(a, 'pastoral.edit'),
			history: can(a, 'people.view'),
			visit: can(a, 'visitation.log'),
			cards: can(a, 'people.view')
		}
	};
};
