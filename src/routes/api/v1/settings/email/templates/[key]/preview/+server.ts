import { api } from '#lib/server/http';
import { previewEmail } from '#lib/server/email/admin';

/**
 * One email with sample content, as the page a mail app would show (admin.settings). ?format=text gives
 * the plain-text version; subject and intro preview unsaved edits.
 */
export const GET = api(async ({ locals, params, url }) => {
	const r = await previewEmail(locals.actor, params.key!, { subject: url.searchParams.get('subject') ?? undefined, intro: url.searchParams.get('intro') ?? undefined });
	const text = url.searchParams.get('format') === 'text';
	return new Response(text ? `Subject: ${r.subject}\n\n${r.text}` : r.html, {
		headers: { 'content-type': text ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'", 'x-frame-options': 'SAMEORIGIN' }
	});
});
