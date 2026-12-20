import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { depositSlipPdf } from '#lib/server/services/pdf';

export const GET = api(async ({ locals, params }) => {
	const r = await depositSlipPdf(locals.actor, params.id!);
	return pdfResponse(r.pdf, r.fileName);
});
