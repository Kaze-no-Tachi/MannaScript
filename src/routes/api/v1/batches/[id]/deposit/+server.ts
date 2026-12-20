import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { depositPdf } from '#lib/server/services/pdf';

export const GET = api(async ({ locals, params }) => {
	const r = await depositPdf(locals.actor, params.id!);
	return pdfResponse(r.pdf, r.fileName);
});
