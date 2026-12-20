import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { visitSheetsPdf } from '#lib/server/services/pdf';
import { linkForPrint } from '#lib/server/services/visitLinks';

/**
 * Visit sheets PDF. A POST because printing makes visit links for the QR codes. Body (JSON or form):
 * { people: "id,id" } (in that order) or { sheet: 1, team, zip } (the night sheet's stops, in route
 * order), with expiresAt for the QR codes; or { linkId, url } for a link just made on Send visit link.
 */
export const POST = api(async ({ locals, request }) => {
	const ct = request.headers.get('content-type') ?? '';
	const body = ct.includes('application/json') ? await request.json() : Object.fromEntries(await request.formData());
	if (body.linkId) {
		const link = await linkForPrint(locals.actor, body);
		const r = await visitSheetsPdf(locals.actor, {}, {}, link);
		return pdfResponse(r.pdf, r.fileName);
	}
	const r = await visitSheetsPdf(locals.actor, body);
	return pdfResponse(r.pdf, r.fileName);
});
