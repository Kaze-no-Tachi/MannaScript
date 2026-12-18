import { isHttpError, isRedirect, json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';

/** Wraps a REST handler so errors always come back as JSON: { error, issues? }. */
export function api(handler: RequestHandler): RequestHandler {
	return async (event) => {
		try {
			return await handler(event);
		} catch (e) {
			if (isRedirect(e)) throw e;
			if (isHttpError(e)) return json({ error: e.body.message }, { status: e.status });
			if (e instanceof SyntaxError) return json({ error: 'The request body is not valid JSON.' }, { status: 400 });
			if (e instanceof z.ZodError) {
				return json(
					{ error: 'Some fields are not valid.', issues: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
					{ status: 400 }
				);
			}
			console.error('[api]', event.request.method, event.url.pathname, e);
			return json({ error: 'Something went wrong on the server.' }, { status: 500 });
		}
	};
}

export async function readJson<T extends z.ZodType>(event: RequestEvent, schema: T): Promise<z.infer<T>> {
	let data: unknown;
	try {
		data = await event.request.json();
	} catch {
		data = {};
	}
	return schema.parse(data);
}

export function actorOf(event: RequestEvent) {
	return event.locals.actor;
}

// Shared field schemas -------------------------------------------------------

const emptyToNull = (v: unknown) => (v === '' || v === undefined ? null : v);

/** Optional text: '' becomes null, whitespace trimmed. */
export const optText = (max = 500) =>
	z.preprocess((v) => (typeof v === 'string' ? emptyToNull(v.trim()) : emptyToNull(v)), z.string().max(max).nullable().optional());

export const reqText = (max = 200) => z.string().trim().min(1, 'Required').max(max);

/** A calendar date as YYYY-MM-DD. */
export const isoDate = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
	.refine((s) => !Number.isNaN(Date.parse(s + 'T00:00:00Z')), 'Not a real date');

export const optDate = z.preprocess(emptyToNull, isoDate.nullable().optional());

export const uuid = z.string().uuid();
