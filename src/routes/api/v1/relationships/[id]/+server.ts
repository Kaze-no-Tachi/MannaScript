import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteRelationship } from '#lib/server/services/people';

export const DELETE = api(async ({ locals, params }) => json(await deleteRelationship(locals.actor, params.id!)));
