import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { documentResponse } from '#lib/server/services/documents';
import { reprintLetter } from '#lib/server/services/letters';

/** One letter from the log, exactly as it was sent: its kept PDF, or (for an older letter) made again from the log. */
export const GET = api(async ({ locals, params }) => {
	const r = await reprintLetter(locals.actor, params.id!);
	if ('file' in r) return documentResponse(r.file, false);
	return pdfResponse(r.pdf, r.fileName);
});
