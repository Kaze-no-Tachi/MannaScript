import { error } from '@sveltejs/kit';
import { ZodError } from 'zod';
import { requireAny } from '#lib/server/actor';
import { visitationSheet, visitationWorkers } from '#lib/server/services/visits';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	const params = Object.fromEntries(url.searchParams);
	try {
		return { sheet: await visitationSheet(a, params), pickers: await visitationWorkers(a), params, query: url.search };
	} catch (e) {
		if (e instanceof ZodError) error(400, e.issues[0]?.message ?? 'Check the filters.');
		throw e;
	}
};
