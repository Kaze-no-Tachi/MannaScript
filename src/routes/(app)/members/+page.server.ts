import { can, peopleScope } from '#lib/server/actor';
import { listPeople } from '#lib/server/services/people';
import { getSavedList, listSavedLists } from '#lib/server/services/reports';
import { listCustomFields } from '#lib/server/services/customFields';
import { listTags } from '#lib/server/services/tags';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = locals.actor;
	const params = Object.fromEntries(url.searchParams);
	let list: { id: string; name: string } | null = null;
	let filters: Record<string, unknown> = { ...params };
	delete filters.list;
	// ?sort=&dir= are the table's sort, done in the browser (the list is not paged): not a server filter.
	delete filters.sort;
	delete filters.dir;
	if (params.list && can(a, 'people.view')) {
		const saved = await getSavedList(a, params.list);
		list = { id: saved.id, name: saved.name };
		filters = { ...(saved.filters as object), ...filters };
	}
	// Members is the church roll. Visitors, prospects and attenders have their own page.
	if (peopleScope(a) === 'all' && !filters.status) filters.status = 'roll';
	const people = await listPeople(a, filters);
	return {
		people,
		filters,
		list,
		scope: peopleScope(a),
		canEdit: can(a, 'people.edit'),
		canLetter: can(a, 'letters.send') && can(a, 'people.view'),
		canSpiritual: can(a, 'spiritual.view'),
		tags: can(a, 'people.view') ? (await listTags(a)).map((t) => ({ id: t.id, name: t.name })) : [],
		savedLists: can(a, 'people.view') ? (await listSavedLists(a)).map((l) => ({ id: l.id, name: l.name })) : [],
		customFields: can(a, 'people.view') ? (await listCustomFields(a)).filter((f) => f.active).map((f) => ({ key: f.key, label: f.label, type: f.type, choices: f.choices })) : []
	};
};
