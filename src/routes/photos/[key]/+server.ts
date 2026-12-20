import { isHttpError } from '@sveltejs/kit';
import { readPhoto } from '#lib/server/services/photos';
import type { RequestHandler } from './$types';

/** Photos are only served here, to signed-in users who may see the person or household. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	try {
		const bytes = await readPhoto(locals.actor, params.key, url.searchParams.get('size') === 'thumb' ? 'thumb' : 'full');
		return new Response(new Uint8Array(bytes), {
			headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }
		});
	} catch (e) {
		if (isHttpError(e)) return new Response(e.body.message, { status: e.status });
		throw e;
	}
};
