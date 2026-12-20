import { error } from '@sveltejs/kit';
import { can } from '#lib/server/actor';
import { getGroup } from '#lib/server/services/groups';
import { listDepartments, recentClassReports, reportableClassIds } from '#lib/server/services/sundaySchool';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const g = await getGroup(locals.actor, params.id);
	if (g.group.kind !== 'class') error(404, 'Class not found.');
	const a = locals.actor!;
	const reportable = can(a, 'ss.class') || can(a, 'ss.edit') ? await reportableClassIds(a) : [];
	return {
		...g,
		departments: await listDepartments(a),
		reports: await recentClassReports(g.group.id),
		canReport: reportable === 'all' || reportable.includes(g.group.id),
		canSeePeople: can(a, 'people.view')
	};
};
