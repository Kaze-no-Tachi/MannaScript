/**
 * MCP tools for reports (reports.md): list_reports (the standard reports the user may open, and their own
 * and shared custom reports) and run_report (one of them, with an optional date range). They run through
 * the same functions as the Reports pages, so columns the user can't see are dropped the same way, and
 * runs that include giving are audited (report:giving). No creating or sharing reports through MCP in v1.
 */
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { defineTool, type ToolDef } from '../define';
import { SECTION_LABEL, runStandardReport, standardReportsFor } from '../../reports/standard';
import { listCustomReports, runCustomReport } from '../../reports/custom';
import { today } from '../../services/common';
import { origin } from '../tokens';
import { cellText, RANGE_PRESETS, resolveRange, type DateRange, type ReportResult } from '#lib/reports';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const listReports = defineTool({
	name: 'list_reports',
	title: 'List reports',
	description:
		'The reports this user may run: the standard reports (church book, outreach, attendance, giving, people), grouped by section, and custom reports they saved or that were shared with their role. Pass an id to run_report. Giving reports are listed only for users who can see giving.',
	scope: 'mannascript:read',
	requires: ['people.view', 'giving.view', 'attendance.view', 'ss.view'],
	input: {},
	run: async ({ actor }) => {
		const standard = standardReportsFor(actor).map((r) => ({ id: r.id, section: SECTION_LABEL[r.section], title: r.title, description: r.description, takesDateRange: r.usesRange }));
		const custom = await listCustomReports(actor);
		const c = (x: (typeof custom.mine)[number]) => ({ id: x.id, name: x.name, description: x.description ?? null, subject: x.subject });
		return {
			summary: `${standard.length} standard ${standard.length === 1 ? 'report' : 'reports'}, ${custom.mine.length} of their own and ${custom.shared.length} shared with them.`,
			data: { standard, myReports: custom.mine.map(c), churchReports: custom.shared.map(c), link: `${origin()}/reports` },
			ids: [...custom.mine, ...custom.shared].map((x) => x.id)
		};
	}
});

/** Rows as plain values (money in dollars, dates as shown), capped so the answer stays readable. */
function shape(r: ReportResult, limit: number, link: string) {
	const rows = r.rows.slice(0, limit).map((row) => Object.fromEntries(r.columns.map((c) => [c.label, c.type === 'cents' ? (row[c.key] === null || row[c.key] === undefined ? null : Number(row[c.key]) / 100) : row[c.key] ?? null])));
	const totals = r.totals && Object.keys(r.totals).length ? Object.fromEntries(r.columns.filter((c) => r.totals![c.key] !== undefined).map((c) => [c.label, cellText(c.type, r.totals![c.key])])) : null;
	const groups = r.groups?.map((g) => ({ label: g.label, rows: g.rows.length, totals: Object.fromEntries(r.columns.filter((c) => g.totals[c.key] !== undefined).map((c) => [c.label, cellText(c.type, g.totals[c.key])])) }));
	return {
		title: r.title,
		subtitle: r.subtitle ?? null,
		note: r.note ?? null,
		range: r.range ? { from: r.range.from, to: r.range.to } : null,
		columns: r.columns.map((c) => ({ label: c.label, type: c.type === 'cents' ? 'dollars' : c.type })),
		rowCount: r.rows.length,
		rows,
		truncated: r.rows.length > limit,
		groups: groups ?? null,
		totals,
		hiddenColumns: r.hidden?.reason ?? null,
		link
	};
}

const runReport = defineTool({
	name: 'run_report',
	title: 'Run a report',
	description:
		'Run one report from list_reports, by id, and get its rows and totals. Standard reports and custom reports alike; a date range (a preset, or from and to) applies to reports that take one, and a saved custom report keeps its own relative dates unless one is given. Columns the user may not see (giving without a giving permission, salvation and baptism records without spiritual records) are left out, and hiddenColumns says so. Money is in dollars.',
	scope: 'mannascript:read',
	requires: ['people.view', 'giving.view', 'attendance.view', 'ss.view'],
	input: {
		id: z.string().min(1).max(80).describe('A report id from list_reports.'),
		range: z.enum(RANGE_PRESETS).optional().describe('this_year, last_year, last_12_months, last_90_days, or custom with from and to.'),
		from: day.optional(),
		to: day.optional(),
		limit: z.number().int().min(1).max(1000).default(200).describe('Most rows to return (default 200, at most 1000); rowCount gives the full count.')
	},
	run: async ({ actor }, a) => {
		const wantsRange = Boolean(a.range || a.from || a.to);
		const range: DateRange | null = wantsRange ? resolveRange(a.range ?? 'custom', today(), { from: a.from, to: a.to }) : null;
		const custom = UUID.test(a.id);
		const r = custom ? await runCustomReport(actor, a.id, { range, output: 'mcp' }) : await runStandardReport(actor, a.id, range, 'mcp');
		if (!r) error(404, 'There is no report by that id.');
		const q = range ? `?range=${range.preset}${range.preset === 'custom' ? `&from=${range.from}&to=${range.to}` : ''}` : '';
		const link = `${origin()}${custom ? `/reports/custom/${a.id}` : `/reports/${a.id}`}${q}`;
		const data = shape(r, a.limit, link);
		return {
			summary: `${r.title}: ${r.rows.length} ${r.rows.length === 1 ? 'row' : 'rows'}${r.range ? `, ${r.range.from} to ${r.range.to}` : ''}${data.truncated ? ` (first ${a.limit} returned)` : ''}.${r.hidden ? ` ${r.hidden.reason}` : ''}`,
			data,
			ids: [a.id]
		};
	}
});

export const REPORT_TOOLS: ToolDef[] = [listReports, runReport];
