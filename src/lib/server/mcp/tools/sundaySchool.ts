/**
 * MCP Sunday school tools (read only). The class roll and the class report are not written through MCP:
 * teachers send those from My class.
 */
import { z } from 'zod';
import { defineTool, type ToolDef } from '../define';
import { overview, sundaySchoolReport, sundaySchoolTotals } from '../../services/sundaySchool';
import { config } from '../../config';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const link = (path: string) => new URL(path, config.baseUrl).toString();
const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const SUNDAY_SCHOOL_TOOLS: ToolDef[] = [
	defineTool({
		name: 'list_classes',
		title: 'List Sunday school classes',
		description: 'Sunday school departments and their classes: teachers, room, how many are enrolled, and the last Sunday reported.',
		scope: 'mannascript:read',
		requires: ['ss.view'],
		input: { includeInactive: z.boolean().default(false).describe('Also list classes that are not active.') },
		run: async ({ actor }, a) => {
			const o = await overview(actor);
			const keep = <T extends { active: boolean }>(c: T) => a.includeInactive || c.active;
			const cls = (c: (typeof o.unassigned)[number]) => ({ id: c.id, name: c.name, teachers: c.teachers, room: c.room, active: c.active, enrolled: c.enrolled, lastReported: c.lastDate, lastPresent: c.lastPresent, link: link(`/sunday-school/classes/${c.id}`) });
			const departments = [
				...o.departments.filter((d) => d.active || d.classes.some(keep)).map((d) => ({ id: d.id as string | null, name: d.name, audience: d.audience as string | null, classes: d.classes.filter(keep).map(cls) })),
				...(o.unassigned.filter(keep).length ? [{ id: null, name: 'No department', audience: null, classes: o.unassigned.filter(keep).map(cls) }] : [])
			];
			const all = departments.flatMap((d) => d.classes);
			return { summary: `${all.length} classes in ${departments.length} departments, ${all.reduce((s, c) => s + c.enrolled, 0)} enrolled.`, data: { departments, notInAClass: o.notInClass }, ids: all.map((c) => c.id) };
		}
	}),

	defineTool({
		name: 'sunday_school_report',
		title: 'Sunday school report',
		description:
			'The Sunday school report for one Sunday: per class and department, enrolled, present, visitors, Bibles and the class offering (for the report only; it is counted with the church offering, never recorded as giving), with last Sunday and the same Sunday last year. Give from and to instead for the church totals of each reported Sunday in a range.',
		scope: 'mannascript:read',
		requires: ['ss.view'],
		input: { date: date.optional().describe('The Sunday (default: the latest reported).'), from: date.optional(), to: date.optional() },
		run: async ({ actor }, a) => {
			if (a.from || a.to) {
				const from = a.from ?? a.to!;
				const to = a.to ?? a.from!;
				const weeks = await sundaySchoolTotals(actor, from, to);
				const avg = weeks.length ? Math.round(weeks.reduce((s, w) => s + w.present, 0) / weeks.length) : 0;
				return { summary: `${weeks.length} Sundays reported from ${from} to ${to}${weeks.length ? `, ${avg} present on average` : ''}.`, data: { from, to, averagePresent: avg, weeks } };
			}
			const r = await sundaySchoolReport(actor, a.date ?? null);
			const t = (x: { enrolled: number; present: number; visitors: number; bibles: number; offeringCents: number }) => ({ ...x, offering: dollars(x.offeringCents) });
			const data = {
				date: r.date,
				reported: `${r.reported} of ${r.classCount}`,
				totals: t(r.totals),
				lastWeek: r.hasLastWeek ? { date: r.lastWeekDate, ...t(r.lastWeek) } : null,
				lastYear: r.hasLastYear ? { date: r.lastYearDate, ...t(r.lastYear) } : null,
				departments: r.departments.map((d) => ({
					name: d.name,
					totals: t(d.totals),
					classes: d.classes.map((c) => ({ id: c.id, name: c.name, reported: c.reported, enrolled: c.enrolled, present: c.present, visitors: c.visitors, bibles: c.bibles, offeringCents: c.offeringCents, lastWeekPresent: c.lastWeekPresent, lastYearPresent: c.lastYearPresent }))
				})),
				link: link(`/sunday-school/report?date=${r.date}`)
			};
			return { summary: `Sunday school on ${r.date}: ${r.totals.present} present of ${r.totals.enrolled} enrolled, ${r.totals.visitors} visitors (${r.reported} of ${r.classCount} classes reported).`, data, ids: r.departments.flatMap((d) => d.classes.map((c) => c.id)) };
		}
	})
];
