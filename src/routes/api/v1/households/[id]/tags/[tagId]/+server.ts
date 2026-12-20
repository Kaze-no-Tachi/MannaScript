import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { removeTag } from '#lib/server/services/tags';

export const DELETE = api(async ({ locals, params }) => json(await removeTag(locals.actor, { kind: 'household', id: params.id! }, params.tagId!)));
