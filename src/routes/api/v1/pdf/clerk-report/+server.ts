import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { clerkReportPdf } from '#lib/server/services/pdf';

export const GET = api(async ({ locals, url }) => {
	const year = Number(url.searchParams.get('year') ?? new Date().getFullYear());
	return pdfResponse(await clerkReportPdf(locals.actor, year), `clerk-report-${year}.pdf`);
});
