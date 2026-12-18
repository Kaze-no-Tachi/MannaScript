import { redirect } from '@sveltejs/kit';
import { finishGoogle } from '$lib/server/google';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => redirect(303, await finishGoogle(event, event.locals.actor));
