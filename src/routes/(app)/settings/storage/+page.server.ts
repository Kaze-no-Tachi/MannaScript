import { storagePage } from '#lib/server/services/storageReport';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => storagePage(locals.actor);
