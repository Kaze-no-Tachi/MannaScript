import { api } from '$lib/server/http';
import { pdfResponse } from '$lib/server/pdfResponse';
import { previewPdf } from '$lib/server/services/statements';

/** A preview of this unit's year-end statement from the gifts as they stand now. */
export const GET = api(async ({ locals, params, url }) => {
	const r = await previewPdf(locals.actor, params.id!, Number(url.searchParams.get('year') ?? new Date().getFullYear()));
	return pdfResponse(r.pdf, r.fileName);
});
