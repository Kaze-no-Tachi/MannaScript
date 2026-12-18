import { api } from '$lib/server/http';
import { readLogo, type LogoStyle } from '$lib/server/services/branding';

/** The church logo, for signed-in users. ?style=web (default), bw or print. */
export const GET = api(async ({ locals, params, url }) => {
	const s = url.searchParams.get('style');
	const style: LogoStyle = s === 'bw' || s === 'print' ? s : 'web';
	const f = await readLogo(locals.actor, params.key!, style);
	return new Response(new Uint8Array(f.body), {
		headers: {
			'content-type': f.type,
			'cache-control': 'private, max-age=86400',
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
			'x-content-type-options': 'nosniff'
		}
	});
});
