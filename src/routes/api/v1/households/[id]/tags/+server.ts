import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { addTag } from '#lib/server/services/tags';

/** Add a tag by name; a new name creates the tag. */
export const POST = api(async ({ locals, params, request }) => json(await addTag(locals.actor, { kind: 'household', id: params.id! }, await request.json()), { status: 201 }));
