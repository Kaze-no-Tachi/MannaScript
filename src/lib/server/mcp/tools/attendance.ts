/**
 * MCP tools for service attendance (head counts): the attendance report (attendance.view) and entering a
 * count (attendance.record), through the same service functions as /attendance and /attendance/report.
 */
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { defineTool, type ToolDef } from '../define';
import { attendanceReport, listServices, saveCount } from '../../services/attendance';
import { origin } from '../tokens';
import { fmtDateLong } from '#lib/format';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const attendanceReportTool = defineTool({
	name: 'attendance_report',
	title: 'Attendance report',
	description:
		'Head counts for each church service, as the Attendance report shows them: for each service the latest count, the 4-week and year averages, the high and low, the same week last year, the year total, every week, and month totals and averages; plus special meetings. Sunday school numbers come from the class reports. Counts are head counts, not a roll: there are no names.',
	scope: 'mannascript:read',
	requires: ['attendance.view'],
	input: {
		year: z.number().int().min(1900).max(2200).optional().describe('Default: this year.'),
		weeks: z.number().int().min(0).max(53).default(13).describe('How many recent weeks of counts to include per service (0 to 53, default 13).')
	},
	run: async ({ actor }, a) => {
		const r = await attendanceReport(actor, { year: a.year });
		const services = r.services.map((s) => ({
			id: s.id,
			name: s.name,
			fromClassReports: s.sundaySchool,
			latest: s.stats.last,
			weekBefore: s.stats.previous,
			average4Weeks: s.stats.avg4,
			averageYear: s.stats.avgYear,
			high: s.stats.high,
			low: s.stats.low,
			sameWeekLastYear: s.stats.lastYear,
			yearTotal: s.yearTotal,
			months: s.months,
			weeks: a.weeks ? s.weeks.slice(-a.weeks).map((w) => ({ date: w.date, total: w.total })) : []
		}));
		const lines = services.filter((s) => s.latest).map((s) => `${s.name} ${s.latest!.total}`);
		return {
			summary: lines.length ? `${r.year}, latest counts: ${lines.join(', ')}.` : `Nothing was counted in ${r.year}.`,
			data: { year: r.year, asOf: r.asOf, services, specialMeetings: r.specials, link: `${origin()}/attendance/report?year=${r.year}` },
			ids: services.map((s) => s.id)
		};
	}
});

const recordServiceCount = defineTool({
	name: 'record_service_count',
	title: 'Record a service head count',
	description:
		'Enter or correct the head count for one church service on one date, as Record a count does. Give the service by name (from attendance_report or the church overview) or, for a special meeting not in the list, specialName. Saving again for the same service and date changes it; the old number stays in the history. Sunday school is read-only once classes have reported (its number comes from the class reports). Ask the user to confirm the numbers before calling.',
	scope: 'mannascript:write',
	requires: ['attendance.record'],
	write: { idempotent: true },
	input: {
		date: day.describe('YYYY-MM-DD; today or earlier.'),
		service: z.string().max(60).optional().describe('The service name, for example "Sunday morning".'),
		specialName: z.string().max(80).optional().describe('Or a special meeting not in the service list, for example "Revival, Tuesday night".'),
		total: z.number().int().min(0).max(100000).describe('Everyone in the room, children and visitors included.'),
		children: z.number().int().min(0).max(100000).optional(),
		visitors: z.number().int().min(0).max(100000).optional(),
		note: z.string().max(500).optional()
	},
	run: async (ctx, a) => {
		if (Boolean(a.service) === Boolean(a.specialName)) error(400, 'Give either service (a name from the service list) or specialName (a special meeting).');
		let serviceId: string | null = null;
		let what = a.specialName ?? '';
		if (a.service) {
			const all = await listServices(ctx.actor);
			const s = all.find((x) => x.name.toLowerCase() === a.service!.trim().toLowerCase());
			if (!s) error(404, `No service is called "${a.service}". The services are: ${all.filter((x) => x.active).map((x) => x.name).join(', ')}.`);
			serviceId = s.id;
			what = s.name;
		}
		const r = await saveCount(ctx.actor, { date: a.date, serviceId, specialName: serviceId ? null : a.specialName, total: a.total, children: a.children, visitors: a.visitors, note: a.note }, { source: 'mcp' });
		return {
			summary: `${r.created ? 'Recorded' : 'Changed'}: ${a.total} at ${what}, ${fmtDateLong(a.date)}.`,
			data: { id: r.count.id, date: r.count.countDate, service: what, total: r.count.total, children: r.count.children, visitors: r.count.visitors, created: r.created },
			ids: [r.count.id],
			links: [`${origin()}/attendance?date=${a.date}`]
		};
	}
});

export const ATTENDANCE_TOOLS: ToolDef[] = [attendanceReportTool, recordServiceCount];
