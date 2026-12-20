import { requireAny } from '#lib/server/actor';
import { listCustomFields } from '#lib/server/services/customFields';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({ fields: await listCustomFields(requireAny(locals.actor, 'admin.settings')) });
