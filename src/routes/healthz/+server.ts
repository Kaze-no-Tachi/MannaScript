import { json } from '@sveltejs/kit';
import { health, healthLimited } from '#lib/server/health';
import type { RequestHandler } from './$types';

/** Health check for Docker and outside uptime monitors. No sign-in; no church or person data. */
export const GET: RequestHandler = async ({ locals }) => {
	if (healthLimited(locals.ip)) return json({ ok: false, error: 'Too many requests.' }, { status: 429, headers: { 'retry-after': '60', 'cache-control': 'no-store' } });
	const h = await health();
	return json(h, { status: h.ok ? 200 : 503, headers: { 'cache-control': 'no-store' } });
};
