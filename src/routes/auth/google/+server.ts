import { startGoogle } from '#lib/server/google';
import type { RequestHandler } from './$types';

/** Off to Google: ?next=/path to sign in, ?connect=1 to connect Google to the signed-in account. */
export const GET: RequestHandler = async (event) => startGoogle(event, event.url.searchParams.get('connect') ? 'connect' : 'signin', event.locals.actor);
