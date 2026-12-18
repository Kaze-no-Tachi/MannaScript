import { api } from '$lib/server/http';
import { pdfResponse } from '$lib/server/pdfResponse';
import { visitationSheetPdf } from '$lib/server/services/pdf';

/** Query: team (comma-separated assignee user ids), zip. */
export const GET = api(async ({ locals, url }) => pdfResponse(await visitationSheetPdf(locals.actor, Object.fromEntries(url.searchParams)), 'visitation-sheet.pdf'));
