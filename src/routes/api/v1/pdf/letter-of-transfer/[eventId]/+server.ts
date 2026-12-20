import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { letterOfTransferPdf } from '#lib/server/services/pdf';

export const GET = api(async ({ locals, params }) => {
	const r = await letterOfTransferPdf(locals.actor, params.eventId!);
	return pdfResponse(r.pdf, r.fileName);
});
