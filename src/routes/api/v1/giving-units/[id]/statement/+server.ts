import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { previewPdf } from '#lib/server/services/statements';

/** A preview of this unit's statement (?year= or ?from=&to=) from the gifts as they stand now. */
export const GET = api(async ({ locals, params, url }) => {
	const q = Object.fromEntries(url.searchParams);
	const r = await previewPdf(locals.actor, params.id!, Object.keys(q).length ? q : { year: new Date().getFullYear() });
	return pdfResponse(r.pdf, r.fileName);
});
