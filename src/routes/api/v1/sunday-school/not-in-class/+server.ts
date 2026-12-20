import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { notInClass } from '#lib/server/services/sundaySchool';

/** Living members and attenders in no class, for one audience (?audience=children|youth|adult). */
export const GET = api(async ({ locals, url }) => json(await notInClass(locals.actor, url.searchParams.get('audience') ?? 'adult')));
