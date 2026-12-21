import { can } from '#lib/server/actor';
import { getPerson } from '#lib/server/services/people';
import { listPastoralNotes } from '#lib/server/services/churchbook';
import { listCustomFields } from '#lib/server/services/customFields';
import { listVisits } from '#lib/server/services/visits';
import { personGroups } from '#lib/server/services/groups';
import { personSundaySchool } from '#lib/server/services/sundaySchool';
import { tagsFor } from '#lib/server/services/tags';
import { givingForPerson } from '#lib/server/services/givingPanel';
import { personPasses } from '#lib/server/pass';
import { lettersFor } from '#lib/server/services/letters';
import { listDocuments, uploadChoices } from '#lib/server/services/documents';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const a = locals.actor;
	const profile = await getPerson(a, params.id);
	return {
		...profile,
		pastoral: can(a, 'pastoral.view') ? await listPastoralNotes(a, params.id) : null,
		visits: await listVisits(a, params.id),
		// Letters sent to them (or to their household with them in it): the Letters line.
		letters: can(a, 'people.view') ? await lettersFor(a, params.id) : null,
		// Documents (theirs and their household's) for people.view; only the visibilities they may open.
		documents: can(a, 'people.view') ? { list: await listDocuments(a, { personId: params.id }), ...(await uploadChoices(a)) } : null,
		groups: (await personGroups(a, [params.id])).filter((g) => g.kind !== 'class'),
		sundaySchool: await personSundaySchool(a, params.id),
		tags: can(a, 'people.view') ? ((await tagsFor('person', [params.id])).get(params.id) ?? []) : null,
		// Giving never reaches anyone without giving.view: the panel is not even loaded for them.
		giving: can(a, 'giving.view') ? await givingForPerson(a, params.id) : null,
		customFields: can(a, 'people.view') ? (await listCustomFields(a)).filter((f) => f.active) : [],
		// The Usher switch and the person's pass devices: administrators who manage users.
		passes: can(a, 'admin.users') ? await personPasses(a, params.id) : null,
		can: {
			edit: can(a, 'people.edit'),
			spiritualEdit: can(a, 'spiritual.edit'),
			pastoralEdit: can(a, 'pastoral.edit'),
			history: can(a, 'people.view'),
			visit: can(a, 'visitation.log'),
			cards: can(a, 'people.view'),
			letters: can(a, 'letters.send') && can(a, 'people.view')
		}
	};
};
