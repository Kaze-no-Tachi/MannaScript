import { can, requireAny } from '#lib/server/actor';
import { KIND_LABEL, listGroups } from '#lib/server/services/groups';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class');
	const kind = url.searchParams.get('kind') ?? '';
	const q = url.searchParams.get('q') ?? '';
	return {
		groups: await listGroups(a, { kind: kind || undefined, q: q || undefined }),
		kind,
		q,
		kinds: KIND_LABEL,
		canAdd: can(a, 'groups.edit') || can(a, 'ss.edit'),
		onlyClasses: !can(a, 'groups.edit')
	};
};
