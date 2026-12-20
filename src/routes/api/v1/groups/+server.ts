import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createGroup, listGroups } from '#lib/server/services/groups';

export const GET = api(async ({ locals, url }) => json(await listGroups(locals.actor, { kind: url.searchParams.get('kind') ?? undefined, q: url.searchParams.get('q') ?? undefined })));
export const POST = api(async ({ locals, request }) => json(await createGroup(locals.actor, await request.json()), { status: 201 }));
