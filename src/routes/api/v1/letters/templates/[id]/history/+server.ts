import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { templateVersions } from '#lib/server/services/letters';

/** Every version of a template, newest first. */
export const GET = api(async ({ locals, params }) => json(await templateVersions(locals.actor, params.id!)));
