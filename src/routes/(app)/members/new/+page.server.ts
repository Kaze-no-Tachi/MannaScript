import { requireAny } from '#lib/server/actor';
import { listHouseholds } from '#lib/server/services/households';
import { listCustomFields } from '#lib/server/services/customFields';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'people.edit');
	return {
		households: (await listHouseholds(a)).map((h) => ({ id: h.id, name: h.name, people: h.people.map((p) => p.name).join(', ') })),
		customFields: (await listCustomFields(a)).filter((f) => f.active).map((f) => ({ key: f.key, label: f.label, type: f.type, choices: f.choices })),
		householdId: url.searchParams.get('household') ?? '',
		joining: url.searchParams.get('joining') ?? '',
		// From global search's "Add a visitor" / "Add a member": the name that was typed.
		first: (url.searchParams.get('first') ?? '').slice(0, 80),
		last: (url.searchParams.get('last') ?? '').slice(0, 80)
	};
};
