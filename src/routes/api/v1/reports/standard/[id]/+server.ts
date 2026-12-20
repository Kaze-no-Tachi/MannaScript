/**
 * A standard report (reports.md part 1) for the date range in ?range= (and from and to for a custom
 * range): the ReportResult as JSON, or ?format=csv or ?format=pdf. 404 for an unknown report, 403 when
 * the report's data is not the caller's to see (giving reports need giving.view, by any route).
 */
import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { pdfResponse } from '#lib/server/pdfResponse';
import { runStandardReport } from '#lib/server/reports/standard';
import { csvResponse, reportCsv, reportFileName, reportPdf } from '#lib/server/reports/output';
import { today } from '#lib/server/services/common';
import { rangeFromParams } from '#lib/reports';

export const GET = api(async ({ locals, params, url }) => {
	const format = url.searchParams.get('format') ?? 'json';
	const output = format === 'csv' ? 'csv' : format === 'pdf' ? 'pdf' : 'screen';
	const r = await runStandardReport(locals.actor, params.id!, rangeFromParams(url.searchParams, today()), output);
	if (format === 'csv') return csvResponse(reportCsv(r), reportFileName(r, 'csv'));
	if (format === 'pdf') return pdfResponse(await reportPdf(r), reportFileName(r, 'pdf'));
	return json(r);
});
