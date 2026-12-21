import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { removeLogo, uploadLogo, type LogoFor } from '#lib/server/services/branding';

/** ?for=paper: the logo for white paper; otherwise the logo for dark backgrounds. */
const which = (url: URL): LogoFor => (url.searchParams.get('for') === 'paper' ? 'paper' : 'dark');

/** Upload a church logo (multipart field "file"): PNG, JPG or a safe SVG, up to 2 MB. */
export const POST = api(async ({ locals, request, url }) => {
	const form = await request.formData().catch(() => null);
	const file = form?.get('file');
	return json(await uploadLogo(locals.actor, file instanceof File ? file : null, which(url)));
});
export const DELETE = api(async ({ locals, url }) => json(await removeLogo(locals.actor, which(url))));
