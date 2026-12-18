import { listBackups } from '$lib/server/services/backup';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => listBackups(locals.actor);
