import { requireAny } from '#lib/server/actor';
import { listCustomFields } from '#lib/server/services/customFields';
import { documentSettings } from '#lib/server/services/documents';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	fields: await listCustomFields(requireAny(locals.actor, 'admin.settings')),
	/** The categories offered when a document is added to a person or household. */
	documentCategories: (await documentSettings()).categories
});
