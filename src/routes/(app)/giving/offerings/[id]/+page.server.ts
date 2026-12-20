import { getBatch } from '#lib/server/services/batches';
import { listFunds } from '#lib/server/services/giving';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const detail = await getBatch(locals.actor, params.id);
	return { ...detail, funds: (await listFunds(locals.actor)).filter((f) => f.active).map((f) => ({ id: f.id, name: f.name })) };
};
