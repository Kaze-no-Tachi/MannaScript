import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { sundaySchoolReportPdf } from '#lib/server/services/pdf';

/** The Sunday school report as a PDF (?date=, default the latest reported Sunday). */
export const GET = api(async ({ locals, url }) => {
	const r = await sundaySchoolReportPdf(locals.actor, url.searchParams.get('date'));
	return pdfResponse(r.pdf, `sunday-school-report-${r.date}.pdf`);
});
