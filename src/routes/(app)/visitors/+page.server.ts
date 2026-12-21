import { can, requireAny } from '#lib/server/actor';
import { listVisitors, staleDays, visitationWorkers } from '#lib/server/services/visits';
import { listTags } from '#lib/server/services/tags';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'people.view', 'people.class');
	const params = Object.fromEntries(url.searchParams);
	const people = await listVisitors(a, params);
	return {
		people,
		params,
		staleDays: await staleDays(),
		canEdit: can(a, 'people.edit'),
		canTag: can(a, 'people.view'),
		tags: can(a, 'people.view') ? (await listTags(a)).map((t) => ({ id: t.id, name: t.name })) : [],
		canRecord: can(a, 'people.edit') || can(a, 'spiritual.edit'),
		canVisit: can(a, 'visitation.log'),
		canLetter: can(a, 'letters.send') && can(a, 'people.view'),
		pickers: can(a, 'visitation.log') ? await visitationWorkers(a) : { workers: [], teams: [] }
	};
};
