import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteCustomField, updateCustomField } from '$lib/server/services/customFields';

export const PATCH = api(async ({ locals, params, request }) => json(await updateCustomField(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteCustomField(locals.actor, params.id!)));
