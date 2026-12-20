import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { brandingSamplePdf } from '#lib/server/services/pdf';

export const GET = api(async ({ locals }) => pdfResponse(await brandingSamplePdf(locals.actor), 'print-sample.pdf'));
