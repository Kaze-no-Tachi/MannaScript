import { api } from '$lib/server/http';
import { pdfResponse } from '$lib/server/pdfResponse';
import { directoryPdf } from '$lib/server/services/pdf';

export const GET = api(async ({ locals }) => pdfResponse(await directoryPdf(locals.actor), 'pictorial-directory.pdf'));
