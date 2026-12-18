import { requireAny } from '$lib/server/actor';
import { getPerson } from '$lib/server/services/people';
import { listCustomFields } from '$lib/server/services/customFields';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const a = requireAny(locals.actor, 'people.edit');
	const { person, household } = await getPerson(a, params.id);
	return {
		person,
		household,
		customFields: (await listCustomFields(a)).filter((f) => f.active).map((f) => ({ key: f.key, label: f.label, type: f.type, choices: f.choices }))
	};
};
