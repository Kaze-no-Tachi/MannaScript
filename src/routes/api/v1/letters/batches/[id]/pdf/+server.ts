import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { batchPdf } from '#lib/server/services/letters';

/** Every letter of the batch in one PDF, in address order. The first time, the letters are logged. */
export const GET = api(async ({ locals, params }) => {
	const r = await batchPdf(locals.actor, params.id!);
	return pdfResponse(r.pdf, r.fileName);
});
