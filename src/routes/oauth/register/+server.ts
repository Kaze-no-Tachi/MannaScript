import { error, json } from '@sveltejs/kit';
import { ZodError } from 'zod';
import { CORS, NO_STORE, guard, preflight } from '#lib/server/mcp/http';
import { registerClient } from '#lib/server/mcp/tokens';
import { mcpLimited } from '#lib/server/mcp/limits';
import type { RequestHandler } from './$types';

/** RFC 7591 dynamic client registration (public clients only). At most 20 an hour from one address. */
export const POST: RequestHandler = async ({ url, request, locals }) => {
	await guard(url);
	if (mcpLimited(`register:${locals.ip ?? 'none'}`, 20, 3_600_000)) error(429, 'Too many registrations. Try again later.');
	try {
		return json(await registerClient(await request.json(), locals.ip ?? null), { status: 201, headers: { ...CORS, ...NO_STORE } });
	} catch (e) {
		if (e instanceof ZodError) return json({ error: 'invalid_client_metadata', error_description: e.issues[0]?.message ?? 'Check the registration.' }, { status: 400, headers: CORS });
		if (e instanceof SyntaxError) return json({ error: 'invalid_client_metadata', error_description: 'The body is not JSON.' }, { status: 400, headers: CORS });
		throw e;
	}
};
export const OPTIONS: RequestHandler = async () => preflight();
