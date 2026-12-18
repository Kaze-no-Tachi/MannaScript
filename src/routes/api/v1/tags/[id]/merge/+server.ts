import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { mergeTag } from '$lib/server/services/tags';

/** Merge this tag into { into }: everyone keeps the surviving tag. */
export const POST = api(async ({ locals, params, request }) => json(await mergeTag(locals.actor, params.id!, await request.json())));
