import { can } from '#lib/server/actor';
import { getHousehold } from '#lib/server/services/households';
import { givingForHousehold } from '#lib/server/services/givingPanel';
import { personGroups } from '#lib/server/services/groups';
import { classesFor } from '#lib/server/services/sundaySchool';
import { tagsFor } from '#lib/server/services/tags';
import { listDocuments, uploadChoices } from '#lib/server/services/documents';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const household = await getHousehold(locals.actor, params.id);
	return {
	household,
	tags: (await tagsFor('household', [params.id])).get(params.id) ?? [],
	groups: (await personGroups(locals.actor, household.members.map((m: { id: string }) => m.id))).filter((g) => g.kind !== 'class'),
	// Each person's Sunday school class (children's especially), for those who see classes.
	classes: Object.fromEntries(await classesFor(locals.actor, household.members.map((m: { id: string }) => m.id))) as Record<string, string>,
	canEdit: can(locals.actor, 'people.edit'),
	canLetter: can(locals.actor, 'letters.send') && can(locals.actor, 'people.view'),
	documents: can(locals.actor, 'people.view') ? { list: await listDocuments(locals.actor, { householdId: params.id }), ...(await uploadChoices(locals.actor)) } : null,
	giving: can(locals.actor, 'giving.view') ? await givingForHousehold(locals.actor, params.id) : null
};
};
