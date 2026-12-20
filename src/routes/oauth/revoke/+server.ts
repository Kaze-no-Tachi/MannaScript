import { CORS, guard, preflight } from '#lib/server/mcp/http';
import { revokeByToken } from '#lib/server/mcp/tokens';
import type { RequestHandler } from './$types';

/** RFC 7009 revocation: always 200, whether or not the token was known. */
export const POST: RequestHandler = async ({ url, request, locals }) => {
	await guard(url);
	const form = new URLSearchParams(await request.text());
	await revokeByToken(form.get('token') ?? '', locals.ip ?? null);
	return new Response(null, { status: 200, headers: CORS });
};
export const OPTIONS: RequestHandler = async () => preflight();
