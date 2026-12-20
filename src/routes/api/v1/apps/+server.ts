import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createPersonalToken, listConnections, mcpEnabled } from '#lib/server/mcp/tokens';

/** Connected apps: GET ?user= (yours, or anyone's for admin.users); POST makes a personal access token (shown once). */
export const GET = api(async ({ locals, url }) => json({ enabled: await mcpEnabled(), apps: await listConnections(locals.actor, url.searchParams.get('user') ?? undefined) }));
export const POST = api(async ({ locals, request }) => json(await createPersonalToken(locals.actor, await request.json()), { status: 201, headers: { 'Cache-Control': 'no-store' } }));
