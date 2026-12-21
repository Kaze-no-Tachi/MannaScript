import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { reprintLetter } from '#lib/server/services/letters';

/** One letter from the log, made again exactly as it was sent. */
export const GET = api(async ({ locals, params }) => {
	const r = await reprintLetter(locals.actor, params.id!);
	return pdfResponse(r.pdf, r.fileName);
});
