import { api } from '$lib/server/http';
import { pdfResponse } from '$lib/server/pdfResponse';
import { visitSheetsPdf } from '$lib/server/services/pdf';
import { linkForPrint } from '$lib/server/services/visitLinks';

/**
 * Visit sheets PDF. ?people=id,id (in that order) or ?sheet=1&team=&zip= (the visitation night sheet's
 * stops, in route order).
 */
export const GET = api(async ({ locals, url }) => {
	const r = await visitSheetsPdf(locals.actor, Object.fromEntries(url.searchParams));
	return pdfResponse(r.pdf, r.fileName);
});

/** Body: { linkId, url } for a visit link just made: its stops, with the link in each QR code. */
export const POST = api(async ({ locals, request }) => {
	const ct = request.headers.get('content-type') ?? '';
	const body = ct.includes('application/json') ? await request.json() : Object.fromEntries(await request.formData());
	const link = await linkForPrint(locals.actor, body);
	const r = await visitSheetsPdf(locals.actor, {}, {}, link);
	return pdfResponse(r.pdf, r.fileName);
});
