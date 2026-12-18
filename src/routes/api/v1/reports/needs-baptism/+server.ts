import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { needsBaptism } from '$lib/server/services/reports';

export const GET = api(async ({ locals }) => json(await needsBaptism(locals.actor)));
