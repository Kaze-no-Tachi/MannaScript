import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { myDigests, setMyDigest } from '#lib/server/email/prefs';

/** My account: the digest emails, and whether I get each. */
export const GET = api(async ({ locals }) => json(await myDigests(locals.actor)));
export const PUT = api(async ({ locals, request }) => json(await setMyDigest(locals.actor, await request.json())));
