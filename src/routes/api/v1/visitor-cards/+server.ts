import { api } from '$lib/server/http';
import { pdfResponse } from '$lib/server/pdfResponse';
import { visitorCardsPdf } from '$lib/server/services/pdf';

/**
 * Visitor cards PDF. ?people=id,id (in that order) or ?sheet=1&team=&zip= (the visitation night
 * sheet's stops, in its order); &layout=card|sheet (remembered as the printer's choice).
 */
export const GET = api(async ({ locals, url }) => {
	const r = await visitorCardsPdf(locals.actor, Object.fromEntries(url.searchParams));
	return pdfResponse(r.pdf, r.fileName);
});
