import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createTemplate, listTemplates } from '#lib/server/services/letters';

export const GET = api(async ({ locals }) => json(await listTemplates(locals.actor)));
export const POST = api(async ({ locals, request }) => json(await createTemplate(locals.actor, await request.json().catch(() => ({}))), { status: 201 }));
