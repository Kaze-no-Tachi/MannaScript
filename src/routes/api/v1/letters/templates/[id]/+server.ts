import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteTemplate, getTemplate, updateTemplate } from '#lib/server/services/letters';

export const GET = api(async ({ locals, params }) => json(await getTemplate(locals.actor, params.id!)));
export const PATCH = api(async ({ locals, params, request }) => json(await updateTemplate(locals.actor, params.id!, await request.json().catch(() => ({})))));
export const DELETE = api(async ({ locals, params }) => json(await deleteTemplate(locals.actor, params.id!)));
