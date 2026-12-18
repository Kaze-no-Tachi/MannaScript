import { importOptions } from '$lib/server/import/service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	options: await importOptions(locals.actor),
	preset: url.searchParams.get('preset') ?? '',
	target: url.searchParams.get('target') ?? ''
});
