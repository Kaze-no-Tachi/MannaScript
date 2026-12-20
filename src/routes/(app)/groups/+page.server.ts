import { can, requireAny } from '#lib/server/actor';
import { KIND_LABEL, listGroups } from '#lib/server/services/groups';
import type { PageServerLoad } from './$types';

/** Ministries, committees, teams and visitation teams. Sunday school classes have their own section. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'groups.view', 'groups.edit');
	const { class: _classes, ...kinds } = KIND_LABEL;
	void _classes;
	const asked = url.searchParams.get('kind') ?? '';
	const kind = asked in kinds ? asked : '';
	const q = url.searchParams.get('q') ?? '';
	return {
		groups: await listGroups(a, { kind: kind || undefined, q: q || undefined }),
		kind,
		q,
		kinds,
		canAdd: can(a, 'groups.edit')
	};
};
