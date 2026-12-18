import { api } from '$lib/server/http';
import { pdfResponse } from '$lib/server/pdfResponse';
import { groupRosterPdf } from '$lib/server/services/pdf';

/** The roster as a PDF; ?photos=1 adds photos. */
export const GET = api(async ({ locals, params, url }) => {
	const r = await groupRosterPdf(locals.actor, params.id!, url.searchParams.get('photos') === '1');
	return pdfResponse(r.pdf, r.fileName);
});
