import { error } from '@sveltejs/kit';
import { ZodError } from 'zod';
import { requireAny } from '#lib/server/actor';
import { visitationSheet } from '#lib/server/services/visits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	const params = Object.fromEntries(url.searchParams);
	try {
		const sheet = await visitationSheet(a, params);
		// The filter lists whoever has stops tonight (any member or attender can be assigned), not every worker.
		const all = params.team ? await visitationSheet(a, { ...params, team: '' }) : sheet;
		const assignees = all.groups.map((g) => ({ key: g.assigneeId, name: g.assignee, team: g.assigneeId.startsWith('team:') })).sort((x, y) => Number(y.team) - Number(x.team) || x.name.localeCompare(y.name));
		return { sheet, assignees, params, query: url.search };
	} catch (e) {
		if (e instanceof ZodError) error(400, e.issues[0]?.message ?? 'Check the filters.');
		throw e;
	}
};
