import { listAudit } from '#lib/server/audit';
import { getPerson } from '#lib/server/services/people';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const { person } = await getPerson(locals.actor, params.id);
	return { person, rows: await listAudit(locals.actor, { entity: 'person', entityId: params.id, limit: 200 }) };
};
