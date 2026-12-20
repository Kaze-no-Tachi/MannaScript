import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { statementPdf } from '#lib/server/services/statements';

export const GET = api(async ({ locals, params }) => {
	const r = await statementPdf(locals.actor, params.id!);
	return pdfResponse(r.pdf, r.fileName);
});
