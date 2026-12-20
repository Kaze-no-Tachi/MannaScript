/**
 * Runs a saved report for whoever asks: ?format=json (default), csv, pdf, or labels (People and
 * Households; &per=person for one label per person). ?range=... (and from, to) replaces the report's own
 * date range for this run. Columns the person can't see are left out; every export is audited.
 */
import { error, json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { customReportLabels, labelsPdf, runCustomReport } from '#lib/server/reports/custom';
import { csvResponse, reportCsv, reportFileName, reportPdf } from '#lib/server/reports/output';
import { pdfResponse } from '#lib/server/pdfResponse';
import { today } from '#lib/server/services/common';
import { rangeFromParams } from '#lib/reports';

export const GET = api(async ({ locals, params, url }) => {
	const range = url.searchParams.has('range') ? rangeFromParams(url.searchParams, today()) : null;
	const format = url.searchParams.get('format') ?? 'json';
	if (format === 'labels') {
		const per = url.searchParams.get('per') === 'person' ? 'person' : 'household';
		const l = await customReportLabels(locals.actor, params.id!, { per, range });
		const slug = l.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
		return pdfResponse(await labelsPdf(l.labels), `${slug}-labels.pdf`);
	}
	if (format !== 'json' && format !== 'csv' && format !== 'pdf') error(400, 'Use format json, csv, pdf or labels.');
	const r = await runCustomReport(locals.actor, params.id!, { range, output: format === 'json' ? 'screen' : format });
	if (format === 'csv') return csvResponse(reportCsv(r), reportFileName(r, 'csv'));
	if (format === 'pdf') return pdfResponse(await reportPdf(r), reportFileName(r, 'pdf'));
	return json(r);
});
