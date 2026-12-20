import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createCustomField, listCustomFields } from '#lib/server/services/customFields';

export const GET = api(async ({ locals }) => json(await listCustomFields(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createCustomField(locals.actor, await request.json()), { status: 201 }));
