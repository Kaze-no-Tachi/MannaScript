import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { addVisitor, findVisitor } from '#lib/server/services/sundaySchool';

/** People already in the church book whose name matches (?q=), before adding a visitor. */
export const GET = api(async ({ locals, params, url }) => json(await findVisitor(locals.actor, params.id!, url.searchParams.get('q') ?? '')));
/** Adds a visitor (new, or someone already in the church book) and marks them present. */
export const POST = api(async ({ locals, params, request }) => json(await addVisitor(locals.actor, params.id!, await request.json()), { status: 201 }));
