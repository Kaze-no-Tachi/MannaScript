/**
 * What every report shares on the server (reports.md): dropping the columns the person running it can't
 * see, CSV, the branded PDF, and the audit row. Standard reports (./standard) and custom reports
 * (./custom) both return a ReportResult and come through here, as does MCP's run_report.
 */
import { db } from '../db';
import { audit } from '../audit';
import { can, type Actor } from '../actor';
import { renderTypst } from '../services/pdf';
import { getChurch } from '../services/settings';
import { today } from '../services/common';
import { cellText, csvValue, rangeText, totalsOf, type ReportColumn, type ReportResult } from '#lib/reports';
import { chartSvg, PRINT_COLORS } from '#lib/reportChart';

/** Whether `actor` may see this column: giving columns need giving.view, others what they list. */
export function canSeeColumn(actor: Actor, c: ReportColumn): boolean {
	if (c.giving && !can(actor, 'giving.view')) return false;
	return (c.needs ?? []).every((p) => can(actor, p));
}

/**
 * The columns `actor` may see, checked every time a report runs, for whoever runs it. Says how many were
 * left out and why ("2 columns are hidden because you can't see giving.").
 */
export function visibleColumns(actor: Actor, columns: ReportColumn[]): { columns: ReportColumn[]; hidden?: { count: number; reason: string } } {
	const keep = columns.filter((c) => canSeeColumn(actor, c));
	const gone = columns.filter((c) => !canSeeColumn(actor, c));
	if (!gone.length) return { columns: keep };
	const giving = gone.some((c) => c.giving);
	const why = giving && gone.every((c) => c.giving) ? "you can't see giving" : giving ? "you can't see giving or some church records" : "you can't see some church records";
	return { columns: keep, hidden: { count: gone.length, reason: `${gone.length === 1 ? '1 column is' : `${gone.length} columns are`} hidden because ${why}.` } };
}

/**
 * Applies visibleColumns to a finished result: drops the hidden columns from it and from every row,
 * group and total, and marks whether what is left includes giving. Use it on any result before it leaves
 * the server, even when the report built its columns with the actor in mind.
 */
export function forViewer(actor: Actor, r: ReportResult): ReportResult {
	const { columns, hidden } = visibleColumns(actor, r.columns);
	const keys = new Set(columns.map((c) => c.key));
	const hrefs = new Set(columns.map((c) => c.hrefKey).filter((k): k is string => !!k));
	// A dropped column takes its value and its link with it (a giver's name links to their page).
	const dropped = new Set(r.columns.filter((c) => !keys.has(c.key)).flatMap((c) => [c.key, ...(c.hrefKey && !hrefs.has(c.hrefKey) ? [c.hrefKey] : [])]));
	const strip = <T extends Record<string, unknown>>(o: T): T => Object.fromEntries(Object.entries(o).filter(([k]) => !dropped.has(k))) as T;
	const out: ReportResult = {
		...r,
		columns,
		rows: r.rows.map(strip),
		groups: r.groups?.map((g) => ({ ...g, rows: g.rows.map(strip), totals: strip(g.totals) })),
		totals: r.totals ? strip(r.totals) : undefined,
		giving: columns.some((c) => c.giving) || Boolean(r.giving && can(actor, 'giving.view')),
		hidden: hidden ?? r.hidden
	};
	// A chart drawn from a hidden giving column goes with it.
	if (hidden && !can(actor, 'giving.view') && r.giving) out.charts = [];
	return out;
}

/** Fills in totals (overall and per group) for the columns marked total, when the report didn't. */
export function withTotals(r: ReportResult): ReportResult {
	if (!r.columns.some((c) => c.total)) return r;
	return {
		...r,
		totals: r.totals ?? totalsOf(r.columns, r.rows),
		groups: r.groups?.map((g) => ({ ...g, totals: Object.keys(g.totals ?? {}).length ? g.totals : totalsOf(r.columns, g.rows) }))
	};
}

export type ReportOutput = 'screen' | 'csv' | 'pdf' | 'labels' | 'mcp';

/**
 * The audit row for running or exporting a report. Every CSV, PDF and label export is audited (as exports
 * are today); running one on screen or through MCP is audited when it includes giving.
 */
export async function auditReport(actor: Actor, r: ReportResult, output: ReportOutput) {
	if ((output === 'screen' || output === 'mcp') && !r.giving) return;
	const action = output === 'pdf' ? 'pdf' : output === 'screen' || output === 'mcp' ? 'open' : 'export';
	await audit(db, actor, {
		action,
		entity: r.giving ? 'report:giving' : 'report',
		entityId: r.id,
		meta: { title: r.title, output, rows: r.rows.length, range: r.range ? { from: r.range.from, to: r.range.to } : null, ...(output === 'mcp' ? { source: 'mcp' } : {}) }
	});
}

const csvCell = (v: string) => {
	// Neutralize spreadsheet formulas, then quote.
	const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
	return `"${safe.replace(/"/g, '""')}"`;
};

/** A file-name-safe slug of the report's title, with the range ("giving-by-fund-2026-01-01-to-2026-12-31"). */
export function reportFileName(r: ReportResult, ext: string) {
	const slug = r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
	return `${slug}${r.range ? `-${r.range.from}-to-${r.range.to}` : `-${today()}`}.${ext}`;
}

/** CSV: one header line, then every row (group by group). Money as dollars, dates as ISO. */
export function reportCsv(r: ReportResult): string {
	const lines = [r.columns.map((c) => csvCell(c.label)).join(',')];
	for (const row of r.rows) lines.push(r.columns.map((c) => csvCell(csvValue(c.type, row[c.key]))).join(','));
	return lines.join('\r\n') + '\r\n';
}

export function csvResponse(csv: string, fileName: string) {
	return new Response(csv, {
		headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${fileName.replace(/[^\w.-]/g, '_')}"`, 'cache-control': 'no-store' }
	});
}

const RIGHT = new Set(['int', 'cents', 'percent', 'days']);

/**
 * The branded PDF: letterhead, title and range, charts, the table (grouped with totals when the report
 * is), page numbers. Landscape when there are more than six columns.
 */
export async function reportPdf(r: ReportResult): Promise<Buffer> {
	const cols = r.columns;
	const text = (row: Record<string, unknown>) => cols.map((c) => cellText(c.type, (row[c.key] ?? null) as never));
	const totalText = (t: Record<string, number> | undefined) => (t ? cols.map((c) => (c.total && t[c.key] !== undefined ? cellText(c.type, t[c.key]) : '')) : null);
	const charts = (r.charts ?? []).map((c, i) => ({ title: c.title, file: `chart-${i}.svg`, svg: chartSvg(c, PRINT_COLORS, { width: 720, height: 220 }) }));
	const hasTotals = cols.some((c) => c.total);
	const data = {
		church: await getChurch(),
		title: r.title,
		rangeText: r.range ? rangeText(r.range) : '',
		subtitleLine: [r.subtitle, r.range ? rangeText(r.range) : null, `${r.rows.length} ${r.rows.length === 1 ? 'row' : 'rows'}`].filter(Boolean).join(' · '),
		note: r.note ?? '',
		hiddenText: r.hidden?.reason ?? '',
		landscape: cols.length > 6,
		columns: cols.map((c) => ({ label: c.label, right: RIGHT.has(c.type) })),
		rows: r.rows.map(text),
		groups: (r.groups ?? []).map((g) => ({ label: g.label, count: g.rows.length, rows: g.rows.map(text), totals: hasTotals ? totalText(g.totals) : null })),
		totals: hasTotals ? totalText(r.totals) : null,
		totalsLabel: r.groups?.length ? 'Total, all' : 'Total',
		charts: charts.map(({ title, file }) => ({ title, file })),
		footnote: `Printed ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} from MannaScript.`
	};
	return renderTypst('report.typ', data, {}, undefined, { inline: Object.fromEntries(charts.map((c) => [c.file, c.svg])) });
}
